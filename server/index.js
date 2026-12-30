const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const db = require('./database');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client/dist')));

const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 25000,
  pingTimeout: 60000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000, // 2 minutes session recovery
    skipMiddlewares: true,
  },
  cors: {
    origin: ["https://graceful-travesseiro-065548.netlify.app", "https://monumental-puffpuff-e1cd70.netlify.app", "http://localhost:5173"],
    methods: ["GET", "POST"]
  }
});

const rooms = {};
const roomTimers = {};
const disconnectTimers = {};
const abandonedRoomTimers = {};
const LOBBY_DISCONNECT_GRACE_PERIOD = 3 * 60 * 1000; // 3 minutes in LOBBY
const ABANDONED_ROOM_TIMEOUT = 30 * 60 * 1000; // 30 minutes if all humans are offline


const COMPREHENSIVE_SEQUENCE = [
  '夢魘', 
  '覺醒隱狼',
  '尋香魅影',
  '覺醒狼王',
  '石像鬼', '機械狼', '魔術師', '守衛', '攝夢人', '狼人', '混沌之魔', '灵鹿', '审判官', '女巫', '預言家', 
  '覺醒預言家',
  '通靈師', '獵魔人', '狼王', '獵人', '守墓人'
];
const WOLF_GROUP_ROLES = ['狼人', '狼王', '狼美人', '白狼王', '惡靈騎士', '夢魘', '血月使徒', '覺醒狼王', '覺醒隱狼', '尋香魅影', '混沌之魔'];


function getDefaultSequenceForMode(mode, config = null) {
  let rolePool = [];
  if (mode === '預女獵') {
    rolePool = ['狼人', '狼人', '狼人', '預言家', '女巫', '獵人', '平民', '平民', '平民'];
  } else if (mode === '尋香識命') {
    rolePool = ['狼人', '狼人', '狼人', '尋香魅影', '覺醒預言家', '女巫', '獵人', '守衛', '平民', '平民', '平民', '平民'];
  } else if (mode === '狼王攝夢人') {
    rolePool = ['狼人', '狼人', '狼人', '狼王', '預言家', '女巫', '獵人', '攝夢人', '平民', '平民', '平民', '平民'];
  } else if (mode === '機械狼通女獵守') {
    rolePool = ['狼人', '狼人', '狼人', '機械狼', '通靈師', '女巫', '獵人', '守衛', '平民', '平民', '平民', '平民'];
  } else if (mode === '混沌审判') {
    rolePool = ['狼人', '狼人', '狼人', '混沌之魔', '預言家', '灵鹿', '审判官', '獵人', '平民', '平民', '平民', '平民'];
  } else if (mode === 'CUSTOM' && config) {
    rolePool = config.rolePool;
  } else {
    // 預女獵白 (Default 12-pax)
    rolePool = ['狼人', '狼人', '狼人', '狼人', '預言家', '女巫', '獵人', '白痴', '平民', '平民', '平民', '平民'];
  }
  
  const activeRoles = new Set();
  rolePool.forEach(role => {
    if (COMPREHENSIVE_SEQUENCE.includes(role)) {
      activeRoles.add(role);
    }
    if (WOLF_GROUP_ROLES.includes(role)) {
      activeRoles.add('狼人');
    }
  });
  
  return COMPREHENSIVE_SEQUENCE.filter(role => activeRoles.has(role));
}

function generateRoomId() {
  let id;
  do { id = Math.floor(1000 + Math.random() * 9000).toString(); } while (rooms[id]);
  return id;
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function getSwappedTarget(room, targetId) {
  if (!room || !targetId || !room.nightActions || !room.nightActions.magicianSwaps || room.nightActions.magicianSwaps.length < 2) {
    return targetId;
  }
  const [id1, id2] = room.nightActions.magicianSwaps;
  if (targetId === id1) return id2;
  if (targetId === id2) return id1;
  return targetId;
}

function checkPhantomBondDeath(room, deadId) {
  if (!room.isBondTriggered && room.nightActions.scentPhantomBonds && room.nightActions.scentPhantomBonds.length === 2) {
    const [b1, b2] = room.nightActions.scentPhantomBonds;
    const b1Swapped = getSwappedTarget(room, b1);
    const b2Swapped = getSwappedTarget(room, b2);
    
    if (deadId === b1Swapped) {
      const partner = room.players.find(p => p.id === b2Swapped);
      if (partner && partner.gameRole && partner.gameRole.isAlive) {
        partner.gameRole.isAlive = false;
        room.isBondTriggered = true;
        return partner;
      }
    } else if (deadId === b2Swapped) {
      const partner = room.players.find(p => p.id === b1Swapped);
      if (partner && partner.gameRole && partner.gameRole.isAlive) {
        partner.gameRole.isAlive = false;
        room.isBondTriggered = true;
        return partner;
      }
    }
  }
  return null;
}

function logNightAction(room, message) {
  if (!room.currentNightActions) {
    room.currentNightActions = [];
  }
  room.currentNightActions.push(message);
  console.log(`[Night Log] Room ${room.id}: ${message}`);
}

function remapPlayerSocketId(room, oldId, newId) {
  if (!room || !oldId || !newId || oldId === newId) return;
  if (room.creator === oldId) room.creator = newId;

  if (Array.isArray(room.swappedIds)) {
    room.swappedIds = room.swappedIds.map(id => (id === oldId ? newId : id));
  }
  if (Array.isArray(room.nightResults)) {
    room.nightResults.forEach(res => {
      if (res && res.id === oldId) res.id = newId;
    });
  }
  if (room.nightActions) {
    const singleFields = [
      'killed', 'verified', 'poisoned', 'guarded', 'dreaming',
      'feared', 'hunted', 'awakenedWolfKingKilled', 'awakenedHiddenWolfMimic', 'judgeTarget'
    ];
    singleFields.forEach(field => {
      if (room.nightActions[field] === oldId) {
        room.nightActions[field] = newId;
      }
    });
    const arrayFields = ['magicianSwaps', 'awakenedSeerVerify', 'scentPhantomBonds', 'chaosDemonSwap'];
    arrayFields.forEach(field => {
      if (Array.isArray(room.nightActions[field])) {
        room.nightActions[field] = room.nightActions[field].map(id => (id === oldId ? newId : id));
      }
    });
  }
}

function clearAbandonedRoomTimer(roomId) {
  if (abandonedRoomTimers[roomId]) {
    clearTimeout(abandonedRoomTimers[roomId]);
    delete abandonedRoomTimers[roomId];
  }
}

function scheduleAbandonedRoomCheck(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  const humans = room.players.filter(p => !p.isMock);
  const allHumansOffline = humans.length === 0 || humans.every(p => p.isOffline);
  if (!allHumansOffline) {
    clearAbandonedRoomTimer(roomId);
    return;
  }
  if (abandonedRoomTimers[roomId]) return;

  abandonedRoomTimers[roomId] = setTimeout(() => {
    const r = rooms[roomId];
    if (r) {
      const remainingHumans = r.players.filter(p => !p.isMock);
      if (remainingHumans.length === 0 || remainingHumans.every(p => p.isOffline)) {
        if (roomTimers[roomId]) {
          clearInterval(roomTimers[roomId]);
          delete roomTimers[roomId];
        }
        console.log(`[Cleanup] Room ${roomId} had all humans offline for 30m. Deleting room.`);
        delete rooms[roomId];
      }
    }
    delete abandonedRoomTimers[roomId];
  }, ABANDONED_ROOM_TIMEOUT);
}

io.on('connection', (socket) => {
  // Handle transparent Socket.io connectionStateRecovery so recovered users aren't kicked
  if (socket.recovered) {
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const existing = room.players.find(p => p.id === socket.id);
      if (existing) {
        existing.isOffline = false;
        const timerKey = `${roomId}_${existing.clientToken || existing.name}`;
        if (disconnectTimers[timerKey]) {
          clearTimeout(disconnectTimers[timerKey]);
          delete disconnectTimers[timerKey];
        }
        clearAbandonedRoomTimer(roomId);
        console.log(`[Recovery] Socket ${socket.id} (${existing.name}) recovered in room ${roomId}.`);
        if (existing.gameRole) {
          socket.emit('assign_role', existing.gameRole);
        }
        if (room.phase === 'ROLE_REVEAL' && room.revealRemaining != null) {
          socket.emit('game_countdown', room.revealRemaining);
        }
        io.to(roomId).emit('room_update', room);
        break;
      }
    }
  }

  socket.on('login', (data) => {
    const user = { name: data.type === 'guest' ? data.name : data.username, id: socket.id, role_type: data.type === 'guest' ? 'guest' : 'user' };
    socket.emit('login_success', user);
  });

  socket.on('create_room', ({ user, mode, config, clientToken }) => {
    const roomId = generateRoomId();
    const gameMode = (mode || '預女獵白').trim();
    const maxPlayers = gameMode === '預女獵' ? 9 : 12;
    
    rooms[roomId] = {
      id: roomId, creator: socket.id, creatorName: user.name, creatorToken: clientToken || null, mode: gameMode,
      players: [{ ...user, id: socket.id, clientToken: clientToken || null, ready: false, spot: 0, isCreator: true, isOffline: false }],
      slots: new Array(config ? config.maxPlayers : maxPlayers).fill(null),
      maxPlayers: config ? config.maxPlayers : maxPlayers, 
      status: 'LOBBY', isSimulation: false,
      swappedIds: [],
      nightHistory: [],
      auditNightHistory: [],
      sheriffEnabled: (config && config.sheriffEnabled) ? config.sheriffEnabled : false,
      sequenceOrder: (config && config.sequenceOrder) ? config.sequenceOrder : getDefaultSequenceForMode(gameMode, config),
      customConfig: config
    };
    if (roomTimers[roomId]) clearInterval(roomTimers[roomId]);
    roomTimers[roomId] = null;
    rooms[roomId].slots[0] = rooms[roomId].players[0];
    socket.join(roomId);
    io.to(roomId).emit('room_update', rooms[roomId]);
  });

  socket.on('join_room', ({ roomId, user, clientToken, isAutoRejoin }) => {
    const room = rooms[roomId];
    if (!room) {
      if (isAutoRejoin) {
        socket.emit('room_not_found', { roomId });
      } else {
        socket.emit('error', '房间不存在或已结束。');
      }
      return;
    }

    let existing = null;
    if (clientToken) {
      existing = room.players.find(p => p.clientToken && p.clientToken === clientToken);
    }
    if (!existing && user?.name) {
      existing = room.players.find(p => p.name === user.name && (!p.clientToken || !clientToken));
    }

    if (existing) {
      const oldId = existing.id;
      existing.id = socket.id;
      existing.isOffline = false;
      if (clientToken && !existing.clientToken) {
        existing.clientToken = clientToken;
      }

      remapPlayerSocketId(room, oldId, socket.id);

      const isRoomCreator = existing.isCreator || (clientToken && room.creatorToken && room.creatorToken === clientToken) || existing.name === room.creatorName;
      if (isRoomCreator) {
        room.creator = socket.id;
        existing.isCreator = true;
      }

      const tokenTimerKey = `${roomId}_${existing.clientToken || existing.name}`;
      const nameTimerKey = `${roomId}_${existing.name}`;
      [tokenTimerKey, nameTimerKey].forEach(key => {
        if (disconnectTimers[key]) {
          clearTimeout(disconnectTimers[key]);
          delete disconnectTimers[key];
        }
      });
      clearAbandonedRoomTimer(roomId);
      console.log(`[Reconnection] Player ${existing.name} reconnected to room ${roomId} (${oldId} -> ${socket.id}).`);

      socket.join(roomId);
      if (existing.gameRole) {
        socket.emit('assign_role', existing.gameRole);
      }
      if (room.phase === 'ROLE_REVEAL' && room.revealRemaining != null) {
        socket.emit('game_countdown', room.revealRemaining);
      }
      io.to(roomId).emit('room_update', room);
      return;
    }

    if (room.players.length >= room.maxPlayers || room.status !== 'LOBBY') {
      if (isAutoRejoin) {
        socket.emit('room_not_found', { roomId });
      } else {
        socket.emit('error', room.status !== 'LOBBY' ? '游戏已开始，无法加入。' : '房间人数已满。');
      }
      return;
    }

    room.players.push({
      ...user,
      id: socket.id,
      clientToken: clientToken || null,
      ready: false,
      spot: null,
      isCreator: user.name === room.creatorName,
      isOffline: false
    });
    clearAbandonedRoomTimer(roomId);

    socket.join(roomId);
    io.to(roomId).emit('room_update', room);
  });

  socket.on('update_room_config', ({ roomId, sequenceOrder, sheriffEnabled }) => {
    const room = rooms[roomId];
    if (room && room.creator === socket.id && room.status === 'LOBBY') {
      if (sequenceOrder) room.sequenceOrder = sequenceOrder;
      if (sheriffEnabled !== undefined) room.sheriffEnabled = sheriffEnabled;
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('select_spot', ({ roomId, spotIndex }) => {
    const room = rooms[roomId];
    if (!room || room.status !== 'LOBBY' || room.slots[spotIndex]) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.ready) return;
    if (player.spot !== null) room.slots[player.spot] = null;
    player.spot = spotIndex;
    room.slots[spotIndex] = player;
    io.to(roomId).emit('room_update', room);
  });

  socket.on('start_game', (roomId) => {
    const room = rooms[roomId];
    if (room && room.creator === socket.id && room.status === 'LOBBY') {
      const unassigned = room.players.filter(p => p.spot === null);
      room.slots.forEach((slot, index) => {
        if (!slot && unassigned.length > 0) {
          const p = unassigned.shift();
          p.spot = index;
          room.slots[index] = p;
        }
      });
      assignRolesAndStart(roomId);
    }
  });

  socket.on('simulate_game', (roomId) => {
    const room = rooms[roomId];
    if (room && room.creator === socket.id && room.status === 'LOBBY') {
      room.isSimulation = true;
      room.slots.forEach((slot, index) => {
        if (!slot) {
          const mockPlayer = { id: `mock-${index}`, name: `座号 ${index + 1}`, ready: true, spot: index, isMock: true };
          room.slots[index] = mockPlayer;
          room.players.push(mockPlayer);
        }
      });
      assignRolesAndStart(roomId);
    }
  });

  socket.on('end_game', (roomId) => {
    const room = rooms[roomId];
    if (room && room.creator === socket.id) {
      if (roomTimers[roomId]) clearInterval(roomTimers[roomId]);
      roomTimers[roomId] = null;
      room.status = 'LOBBY';
      room.phase = null;
      room.revealRemaining = null;
      room.speakingOrder = null;
      room.currentSequenceId = 0;
      room.isSimulation = false;
      room.swappedIds = [];
      room.nightHistory = [];
      room.auditNightHistory = [];
      room.players = room.players.filter(p => !p.isMock);
      room.slots = room.slots.map(s => (s?.isMock ? null : s));
      room.players.forEach(p => { p.ready = false; p.gameRole = null; });
      io.to(roomId).emit('room_update', room);
    }
  });

  async function assignRolesAndStart(roomId) {
    const room = rooms[roomId];
    if (!room || room.status === 'STARTED') return; // Guard against multiple calls
    room.status = 'STARTED'; // Lock synchronously against mobile double-tap races
    console.log(`[Transition] Room: ${roomId} - Assigning Roles & Entering REVEAL Phase immediately`);
    const rolesMeta = await db.getRoles();
    
    let rolePool = [];
    if (room.mode === '預女獵') {
      rolePool = ['狼人', '狼人', '狼人', '預言家', '女巫', '獵人', '平民', '平民', '平民'];
    } else if (room.mode === '尋香識命') {
      rolePool = ['狼人', '狼人', '狼人', '尋香魅影', '覺醒預言家', '女巫', '獵人', '守衛', '平民', '平民', '平民', '平民'];
    } else if (room.mode === '狼王攝夢人') {
      rolePool = ['狼人', '狼人', '狼人', '狼王', '預言家', '女巫', '獵人', '攝夢人', '平民', '平民', '平民', '平民'];
    } else if (room.mode === '機械狼通女獵守') {
      rolePool = ['狼人', '狼人', '狼人', '機械狼', '通靈師', '女巫', '獵人', '守衛', '平民', '平民', '平民', '平民'];
    } else if (room.mode === '混沌审判') {
      rolePool = ['狼人', '狼人', '狼人', '混沌之魔', '預言家', '灵鹿', '审判官', '獵人', '平民', '平民', '平民', '平民'];
    } else if (room.mode === 'CUSTOM' && room.customConfig) {
      rolePool = room.customConfig.rolePool;
    } else {
      rolePool = ['狼人', '狼人', '狼人', '狼人', '預言家', '女巫', '獵人', '白痴', '平民', '平民', '平民', '平民'];
    }
    
    shuffle(rolePool);
    room.slots.forEach((player, index) => {
      if (player) {
        const roleName = rolePool[index];
        const meta = roleName ? rolesMeta.find(r => r.name === roleName) : null;
        if (meta) {
          player.gameRole = { name: meta.name, alignment: meta.alignment, description: meta.description, ability: meta.ability, isAlive: true };
          // Initialize new role variables
          player.gameRole.claws = meta.name === '覺醒狼王' ? 2 : 0;
          player.gameRole.mimickedFrom = null;
          player.gameRole.canSelfExplode = meta.name !== '混沌之魔';
          player.gameRole.hasShot = false;
          if (!player.isMock) io.to(player.id).emit('assign_role', player.gameRole);
        } else {
          console.warn(`[Warning] No role meta found for index ${index} (roleName: ${roleName}). Falling back to Villager.`);
          const villagerMeta = rolesMeta.find(r => r.name === '平民');
          player.gameRole = { name: villagerMeta.name, alignment: villagerMeta.alignment, description: villagerMeta.description, ability: villagerMeta.ability, isAlive: true };
          player.gameRole.claws = 0;
          player.gameRole.mimickedFrom = null;
          player.gameRole.canSelfExplode = true;
          player.gameRole.hasShot = false;
        }
      }
    });
    room.status = 'STARTED';
    room.phase = 'ROLE_REVEAL';
    room.isBondTriggered = false;
    room.scentKnownWolfSpot = null;
    room.currentSequenceId = 0; 
    room.swappedIds = [];
    room.nightHistory = [];
    room.auditNightHistory = [];
    room.round = 0;
    room.nightActions = { 
      killed: null, 
      verified: null, 
      saved: false, 
      poisoned: null,
      guarded: null,
      dreaming: null,
      feared: null,
      hunted: null,
      magicianSwaps: [],
      awakenedSeerVerify: [],
      scentPhantomBonds: [],
      awakenedWolfKingKilled: null,
      awakenedHiddenWolfMimic: null,
      // Chaos demon / spirit deer / judge - initialized at game start
      chaosDemonUsed: false,
      chaosDemonSwap: null,
      spiritDeerActiveUsed: false,
      spiritDeerPassiveAlive: true,
      spiritDeerActivatedThisNight: false,
      judgeUsed: false,
      judgeTarget: null
    };

    // Dynamically filter sequenceOrder based on active roles in the pool
    const activeRoles = new Set();
    rolePool.forEach(role => {
      if (COMPREHENSIVE_SEQUENCE.includes(role)) {
        activeRoles.add(role);
      }
      if (WOLF_GROUP_ROLES.includes(role)) {
        activeRoles.add('狼人');
      }
    });

    if (room.sequenceOrder) {
      room.sequenceOrder = room.sequenceOrder.filter(role => activeRoles.has(role));
      const missingRoles = COMPREHENSIVE_SEQUENCE.filter(role => activeRoles.has(role) && !room.sequenceOrder.includes(role));
      room.sequenceOrder = [...room.sequenceOrder, ...missingRoles];
    } else {
      room.sequenceOrder = COMPREHENSIVE_SEQUENCE.filter(role => activeRoles.has(role));
    }

    // Start 30s Reveal Countdown immediately (server tracks remaining seconds for reconnects)
    if (roomTimers[roomId]) clearInterval(roomTimers[roomId]);
    let revealCount = 30;
    room.revealRemaining = revealCount;

    io.to(roomId).emit('room_update', room);

    console.log(`[Reveal Phase] Room: ${roomId} - Status is now STARTED. Starting 30s Reveal Timer.`);

    io.to(roomId).emit('game_countdown', revealCount);
    
    roomTimers[roomId] = setInterval(() => {
      revealCount--;
      room.revealRemaining = Math.max(0, revealCount);
      io.to(roomId).emit('game_countdown', revealCount);
      if (revealCount <= 0) {
        clearInterval(roomTimers[roomId]);
        roomTimers[roomId] = null;
        console.log(`[Reveal Phase] Room: ${roomId} - Countdown finished. Waiting for manual Enter Night by creator.`);
      }
    }, 1000);
  }

  function startNight(roomId) {
    const room = rooms[roomId];
    if (!room || room.status === 'NIGHT') return; 
    
    console.log(`[Night Phase] Room: ${roomId} - Transitioning to NIGHT`);
    room.status = 'NIGHT';
    room.round = (room.round || 0) + 1;
    room.currentSequenceId = 1;
    room.phase = 'NIGHT_DUSK';
    room.speakingOrder = null;
    room.currentNightActions = [];
    if (!room.nightHistory) room.nightHistory = [];
    if (!room.auditNightHistory) room.auditNightHistory = [];

    // Reset nightActions but preserve scentPhantomBonds across nights
    const existingBonds = room.nightActions ? room.nightActions.scentPhantomBonds : [];
    const chaosDemonUsed = room.nightActions ? room.nightActions.chaosDemonUsed : false;
    const spiritDeerActiveUsed = room.nightActions ? room.nightActions.spiritDeerActiveUsed : false;
    const spiritDeerPassiveAlive = room.nightActions ? (room.nightActions.spiritDeerPassiveAlive !== undefined ? room.nightActions.spiritDeerPassiveAlive : true) : true;
    const judgeUsed = room.nightActions ? room.nightActions.judgeUsed : false;

    room.nightActions = { 
      killed: null, 
      verified: null, 
      saved: false, 
      poisoned: null,
      guarded: null,
      dreaming: null,
      feared: null,
      hunted: null,
      magicianSwaps: [],
      awakenedSeerVerify: [],
      scentPhantomBonds: existingBonds,
      awakenedWolfKingKilled: null,
      awakenedHiddenWolfMimic: null,
      // Chaos demon / spirit deer / judge - game-long state
      chaosDemonUsed,
      chaosDemonSwap: null,         // reset each night
      spiritDeerActiveUsed,
      spiritDeerPassiveAlive,
      spiritDeerActivatedThisNight: false,  // reset each night
      judgeUsed,
      judgeTarget: null             // reset each night
    };

    // Check for Awakened Hidden Wolf activation
    const hiddenWolf = room.players.find(p => p.gameRole && p.gameRole.name === '覺醒隱狼' && p.gameRole.isAlive);
    if (hiddenWolf) {
      const otherWolves = room.players.filter(p => p.id !== hiddenWolf.id && WOLF_GROUP_ROLES.includes(p.gameRole?.name));
      const allOtherWolvesDead = otherWolves.length > 0 && otherWolves.every(p => !p.gameRole?.isAlive);
      if (allOtherWolvesDead) {
        hiddenWolf.gameRole.isAwakened = true;
      }
    }

    io.to(roomId).emit('room_update', room);
  }

  socket.on('enter_night', (roomId) => {
    const room = rooms[roomId];
    if (!room || (room.status !== 'STARTED' && !(room.status === 'DAY' && room.phase === 'VOTING'))) return;
    
    // Ensure only creator can start the night
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !player.isCreator) return;

    if (roomTimers[roomId]) {
      clearInterval(roomTimers[roomId]);
      roomTimers[roomId] = null;
    }
    startNight(roomId);
  });

  socket.on('advance_sequence', ({ roomId, currentId }) => {
    const room = rooms[roomId];
    if (!room) return;

    if (currentId !== room.currentSequenceId) {
       console.log(`[Sequence Guard] Ignoring outdated/duplicate request. Client: ${currentId}, Server: ${room.currentSequenceId}`);
       return;
    }

    const seqMap = { 
      '狼人': 'NIGHT_WEREWOLVES', 
      '女巫': 'NIGHT_WITCH', 
      '預言家': 'NIGHT_SEER', 
      '獵人': 'NIGHT_HUNTER',
      '守衛': 'NIGHT_GUARD',
      '魔術師': 'NIGHT_MAGICIAN',
      '攝夢人': 'NIGHT_DREAMCATCHER',
      '通靈師': 'NIGHT_PSYCHIC',
      '石像鬼': 'NIGHT_GARGOYLE',
      '夢魘': 'NIGHT_NIGHTMARE',
      '機械狼': 'NIGHT_MECHANICAL_WOLF',
      '獵魔人': 'NIGHT_DEMON_HUNTER',
      '守墓人': 'NIGHT_GRAVEDIGGER',
      '狼王': 'NIGHT_WOLF_KING',
      '覺醒預言家': 'NIGHT_AWAKENED_SEER',
      '覺醒狼王': 'NIGHT_AWAKENED_WOLF_KING',
      '覺醒隱狼': 'NIGHT_AWAKENED_HIDDEN_WOLF',
      '尋香魅影': 'NIGHT_SCENT_PHANTOM',
      '混沌之魔': 'NIGHT_CHAOS_DEMON',
      '灵鹿': 'NIGHT_SPIRIT_DEER',
      '审判官': 'NIGHT_JUDGE',
    };

    let nextIndex = currentId - 1;
    let nextRole = null;
    let nextPhase = null;

    while (nextIndex < room.sequenceOrder.length) {
      const candidateRole = room.sequenceOrder[nextIndex];
      const phase = seqMap[candidateRole];
      let isActive = false;

      if (candidateRole === '狼人') {
        const livingWolves = room.players.filter(p => p.gameRole && p.gameRole.isAlive && WOLF_GROUP_ROLES.includes(p.gameRole.name));
        isActive = livingWolves.length > 0;
      } else if (candidateRole === '覺醒隱狼') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '覺醒隱狼');
        isActive = actor && actor.gameRole.isAlive && actor.gameRole.isAwakened;
      } else if (candidateRole === '尋香魅影') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '尋香魅影');
        isActive = actor && actor.gameRole.isAlive;
      } else if (candidateRole === '覺醒狼王') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '覺醒狼王');
        isActive = actor && actor.gameRole.isAlive;
      } else if (candidateRole === '审判官') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '审判官' && p.gameRole.isAlive);
        // Judge can only act from round 2, and only if skill not yet used
        isActive = actor && room.round >= 2 && !room.nightActions.judgeUsed;
      } else if (candidateRole === '灵鹿') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '灵鹿' && p.gameRole.isAlive);
        isActive = !!actor;
      } else if (candidateRole === '混沌之魔') {
        const actor = room.players.find(p => p.gameRole && p.gameRole.name === '混沌之魔' && p.gameRole.isAlive);
        // Chaos Demon phase is active if alive (can skip too)
        isActive = !!actor;
      } else {
        const actors = room.players.filter(p => p.gameRole && p.gameRole.name === candidateRole && p.gameRole.isAlive);
        isActive = actors.length > 0;
      }

      if (isActive) {
        nextRole = candidateRole;
        nextPhase = phase;
        break;
      }
      nextIndex++;
    }

    if (nextRole && nextPhase) {
      room.phase = nextPhase;
      room.currentSequenceId = nextIndex + 2;

      // Calculate Scent-Seeking Phantom teammate discovery on Night 1 turn
      if (nextPhase === 'NIGHT_SCENT_PHANTOM' && room.round === 1) {
        const phantom = room.players.find(p => p.gameRole && p.gameRole.name === '尋香魅影');
        if (phantom) {
          const otherWolves = room.slots.filter(p => p && p.id !== phantom.id && WOLF_GROUP_ROLES.includes(p.gameRole?.name));
          if (otherWolves.length > 0) {
            const randomWolf = otherWolves[Math.floor(Math.random() * otherWolves.length)];
            const wolfSpot = room.slots.findIndex(s => s?.id === randomWolf.id) + 1;
            room.scentKnownWolfSpot = wolfSpot;
          }
        }
      }

      io.to(roomId).emit('room_update', room);
    } else {
      room.currentSequenceId = room.sequenceOrder.length + 2; 
      transitionToDay(roomId);
    }
  });

  function transitionToDay(roomId) {
    const room = rooms[roomId];
    if (!room || room.status !== 'NIGHT') return;
    room.status = 'DAY';
    room.phase = 'RESULTS';
    
    const na = room.nightActions;
    const { saved } = na;
    const guarded = getSwappedTarget(room, na.guarded);
    const dreaming = getSwappedTarget(room, na.dreaming);
    
    // Snapshot original raw actions for separate audit log before any resolution/swap edits
    const rawAuditActions = room.currentNightActions && room.currentNightActions.length > 0
      ? [...room.currentNightActions]
      : ['無任何夜間行動提交。'];
    const resolutionNotes = [];

    // ─── Spirit Deer Peace Night (Active Skill) ───
    // If spirit deer activated peace night, wolf kill and judge execution fail
    let effectiveKilled = na.spiritDeerActivatedThisNight ? null : getSwappedTarget(room, na.killed);
    let effectiveJudgeTarget = na.spiritDeerActivatedThisNight ? null : getSwappedTarget(room, na.judgeTarget);
    let effectivePoisoned = getSwappedTarget(room, na.poisoned);
    let effectiveHunted = getSwappedTarget(room, na.hunted);

    // ─── Chaos Demon Death-Info Swap ───
    // Kept completely separate from player roles/alignments; only swaps death settlement info
    let swapPair = null;
    let swapSpotA = null;
    let swapSpotB = null;
    const swapEffectLogs = [];

    if (na.chaosDemonSwap && na.chaosDemonSwap.length === 2 && !na.chaosDemonUsed) {
      const [swapA, swapB] = na.chaosDemonSwap;
      const pA = room.players.find(p => p.id === swapA && p.gameRole?.isAlive && !p.gameRole?.hasSelfExploded);
      const pB = room.players.find(p => p.id === swapB && p.gameRole?.isAlive && !p.gameRole?.hasSelfExploded);

      if (pA && pB) {
        swapPair = [swapA, swapB];
        swapSpotA = room.slots.findIndex(s => s?.id === swapA) + 1;
        swapSpotB = room.slots.findIndex(s => s?.id === swapB) + 1;

        const swapDeathId = (id) => {
          if (!id) return id;
          if (id === swapA) return swapB;
          if (id === swapB) return swapA;
          return id;
        };

        const beforeKilled = effectiveKilled;
        const beforeJudge = effectiveJudgeTarget;
        const beforePoisoned = effectivePoisoned;
        const beforeHunted = effectiveHunted;

        effectiveKilled = swapDeathId(effectiveKilled);
        effectiveJudgeTarget = swapDeathId(effectiveJudgeTarget);
        effectivePoisoned = swapDeathId(effectivePoisoned);
        effectiveHunted = swapDeathId(effectiveHunted);

        if (beforeKilled && beforeKilled !== effectiveKilled) {
          const fromSpot = room.slots.findIndex(s => s?.id === beforeKilled) + 1;
          const toSpot = room.slots.findIndex(s => s?.id === effectiveKilled) + 1;
          swapEffectLogs.push(`混沌之魔死亡信息置換生效：狼人擊殺結算由 #${fromSpot} 號改為 #${toSpot} 號玩家`);
        }
        if (beforeJudge && beforeJudge !== effectiveJudgeTarget) {
          const fromSpot = room.slots.findIndex(s => s?.id === beforeJudge) + 1;
          const toSpot = room.slots.findIndex(s => s?.id === effectiveJudgeTarget) + 1;
          swapEffectLogs.push(`混沌之魔死亡信息置換生效：審判官審判決算由 #${fromSpot} 號改為 #${toSpot} 號玩家`);
        }
        if (beforePoisoned && beforePoisoned !== effectivePoisoned) {
          const fromSpot = room.slots.findIndex(s => s?.id === beforePoisoned) + 1;
          const toSpot = room.slots.findIndex(s => s?.id === effectivePoisoned) + 1;
          swapEffectLogs.push(`混沌之魔死亡信息置換生效：女巫毒殺結算由 #${fromSpot} 號改為 #${toSpot} 號玩家`);
        }
        if (beforeHunted && beforeHunted !== effectiveHunted) {
          const fromSpot = room.slots.findIndex(s => s?.id === beforeHunted) + 1;
          const toSpot = room.slots.findIndex(s => s?.id === effectiveHunted) + 1;
          swapEffectLogs.push(`混沌之魔死亡信息置換生效：獵魔人狩獵結算由 #${fromSpot} 號改為 #${toSpot} 號玩家`);
        }

        // Death-info swap took effect this night; permanently consume Chaos Demon's skill
        na.chaosDemonUsed = true;
      }
    }

    const killed = effectiveKilled;
    const poisoned = effectivePoisoned;
    const hunted = effectiveHunted;
    const judgeTarget = effectiveJudgeTarget;

    const results = [];
    const deathMap = new Set();

    // ─── Werewolf Kill vs Guard/Witch/Spirit Deer ───
    if (killed) {
      const isGuarded = (guarded === killed);
      const isSaved = saved;
      const wolfKillIsLethal = (isGuarded && isSaved) || (!isGuarded && !isSaved);

      if (wolfKillIsLethal) {
        const spiritDeerPlayer = room.players.find(p => p.gameRole?.name === '灵鹿' && p.gameRole?.isAlive);
        const isSpiritDeerTarget = spiritDeerPlayer && killed === spiritDeerPlayer.id;

        if (isSpiritDeerTarget && na.spiritDeerPassiveAlive) {
          // Passive triggers: spirit deer survives, passive consumed, active permanently disabled
          na.spiritDeerPassiveAlive = false;
          na.spiritDeerActiveUsed = true;
          const note = `灵鹿被動技能觸發：成功抵禦狼人攻擊，被動永久消耗，主動技能同時失效`;
          resolutionNotes.push(note);
          logNightAction(room, note);
        } else {
          deathMap.add(killed);
        }
      }
    }

    // ─── Witch Poison ───
    if (poisoned) {
      const target = room.players.find(p => p.id === poisoned);
      if (target && target.gameRole.name !== '獵魔人') {
        deathMap.add(poisoned);
      }
    }

    // ─── Demon Hunter Hunt ───
    if (hunted) {
      const target = room.players.find(p => p.id === hunted);
      const hunter = room.players.find(p => p.gameRole.name === '獵魔人');
      if (target && target.gameRole.alignment === 'Bad') {
        deathMap.add(hunted);
      } else if (target && hunter) {
        deathMap.add(hunter.id);
      }
    }

    // ─── Judge Execution ───
    if (judgeTarget) {
      const target = room.players.find(p => p.id === judgeTarget && p.gameRole?.isAlive);
      if (target) {
        const spiritDeerPlayer = room.players.find(p => p.gameRole?.name === '灵鹿' && p.gameRole?.isAlive);
        const isSpiritDeerTarget = spiritDeerPlayer && judgeTarget === spiritDeerPlayer.id;

        if (isSpiritDeerTarget && na.spiritDeerPassiveAlive) {
          na.spiritDeerPassiveAlive = false;
          na.spiritDeerActiveUsed = true;
          const note = `灵鹿被動技能觸發：成功抵禦審判官審判，被動永久消耗，主動技能同時失效`;
          resolutionNotes.push(note);
          logNightAction(room, note);
        } else {
          deathMap.add(judgeTarget);
        }
      }
    }

    // ─── Dreamcatcher Logic ───
    if (dreaming) {
      const dreamcatcher = room.players.find(p => p.gameRole.name === '攝夢人');
      if (dreamcatcher && deathMap.has(dreamcatcher.id)) {
        deathMap.add(dreaming);
      }
    }

    // ─── Scent-Seeking Phantom Binding ───
    let linkKilledId = null;
    if (!room.isBondTriggered && na.scentPhantomBonds && na.scentPhantomBonds.length === 2) {
      const [b1, b2] = na.scentPhantomBonds;
      const b1Swapped = getSwappedTarget(room, b1);
      const b2Swapped = getSwappedTarget(room, b2);

      const b1Dies = deathMap.has(b1Swapped);
      const b2Dies = deathMap.has(b2Swapped);

      if (b1Dies && !b2Dies) {
        deathMap.add(b2Swapped);
        linkKilledId = b2Swapped;
        room.isBondTriggered = true;
        console.log(`[Scent Phantom Link] Night death triggered link on ${b2Swapped}`);
      } else if (b2Dies && !b1Dies) {
        deathMap.add(b1Swapped);
        linkKilledId = b1Swapped;
        room.isBondTriggered = true;
        console.log(`[Scent Phantom Link] Night death triggered link on ${b1Swapped}`);
      } else if (b1Dies && b2Dies) {
        room.isBondTriggered = true;
      }
    }

    // ─── Apply Deaths & Collect Results ───
    deathMap.forEach(pid => {
      const p = room.players.find(p => p.id === pid);
      if (p && p.gameRole.isAlive) {
        p.gameRole.isAlive = false;
        results.push({ name: p.name, id: p.id, type: 'died' });

        // Gun/Claws Status
        const hasWolfClaw = p.gameRole.claws > 0;
        const isJudgeKill = (pid === judgeTarget);

        if (p.gameRole.name === '獵人' || p.gameRole.name === '狼王' || p.gameRole.name === '覺醒狼王' || hasWolfClaw) {
          const isLinkKilled = (pid === linkKilledId);
          const isPoisoned = poisoned === pid;
          // Hunter killed by Judge (directly or via Chaos Demon swap) cannot shoot
          const isJudgeKilledHunter = isJudgeKill && p.gameRole.name === '獵人';
          p.gameRole.canShoot = !isPoisoned && !isLinkKilled && !isJudgeKilledHunter;
        }
      }
    });

    // ─── Night History Logs (Creator Final Log vs Separate Audit Log) ───
    if (!room.nightHistory) room.nightHistory = [];
    if (!room.auditNightHistory) room.auditNightHistory = [];

    // 1. Preserve original raw action records separately for auditing
    room.auditNightHistory.push({
      night: room.round || 1,
      actions: rawAuditActions
    });

    // 2. Build creator's final night history log reflecting Chaos Demon swap
    const finalNightActions = rawAuditActions.map(entry => {
      if (!swapPair) return entry;
      const deathPrefixes = ['狼人擊殺：', '审判官：審判 ', '女巫毒殺：', '獵魔人狩獵：'];
      const isDeathAction = deathPrefixes.some(prefix => entry.startsWith(prefix));
      if (!isDeathAction) return entry;

      const tokenA = `#${swapSpotA} 玩家`;
      const tokenB = `#${swapSpotB} 玩家`;
      if (entry.includes(tokenA)) {
        return entry.replace(tokenA, `${tokenB}（死亡信息置換）`);
      }
      if (entry.includes(tokenB)) {
        return entry.replace(tokenB, `${tokenA}（死亡信息置換）`);
      }
      return entry;
    });

    swapEffectLogs.forEach(msg => finalNightActions.push(msg));
    if (na.spiritDeerActivatedThisNight) {
      finalNightActions.push(`灵鹿平安夜生效：當晚狼人擊殺及審判官審判均失效`);
    }
    resolutionNotes.forEach(msg => finalNightActions.push(msg));

    const finalDeathSummary = results.length === 0
      ? '結算結果：昨晚是平安夜，無人死亡'
      : `結算結果：出局玩家為 ${results.map(r => `#${room.slots.findIndex(s => s?.id === r.id) + 1} ${r.name}`).join('、')}`;
    finalNightActions.push(finalDeathSummary);

    room.nightHistory.push({
      night: room.round || 1,
      actions: finalNightActions,
      auditActions: rawAuditActions
    });

    room.nightResults = results;
    room.speakingOrder = null;
    console.log(`[Transition] Room: ${roomId} - Switching to DAY. Results:`, results);
    
    if (room.sheriffEnabled) {
      room.phase = 'SHERIFF';
    } else {
      room.phase = 'RESULTS';
    }
    io.to(roomId).emit('room_update', room);
  }

  socket.on('proceed_to_results', (roomId) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'SHERIFF') return;
    
    const player = room.players.find(p => p.id === socket.id);
    if (!player || (!player.isCreator && !(room.isSimulation && socket.id === room.creator))) return;

    room.phase = 'RESULTS';
    io.to(roomId).emit('room_update', room);
  });

  socket.on('proceed_to_voting', (roomId) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'RESULTS') return;
    
    const player = room.players.find(p => p.id === socket.id);
    if (!player || (!player.isCreator && !(room.isSimulation && socket.id === room.creator))) return;

    room.phase = 'VOTING';
    io.to(roomId).emit('room_update', room);
  });

  // --- RANDOM DICE: Speaking Order (Only 1 roll per day) ---
  socket.on('roll_speaking_order', (roomId) => {
    const room = rooms[roomId];
    if (!room || room.status !== 'DAY' || (room.phase !== 'RESULTS' && room.phase !== 'VOTING')) return;
    if (room.speakingOrder) return; // Strictly 1 roll per day

    const player = room.players.find(p => p.id === socket.id);
    if (!player || (!player.isCreator && !(room.isSimulation && socket.id === room.creator))) return;

    const totalSeats = room.slots.length;
    const aliveSeats = [];
    room.slots.forEach((p, idx) => {
      if (p && (p.gameRole?.isAlive || p.gameRole?.isIdiotRevealed)) {
        aliveSeats.push(idx + 1);
      }
    });
    if (aliveSeats.length === 0) return;

    const aliveSet = new Set(aliveSeats);
    const deadLastNightSeats = (room.nightResults || [])
      .map(r => room.slots.findIndex(s => s && (s.id === r.id || s.name === r.name)) + 1)
      .filter(seat => seat > 0);

    const direction = crypto.randomInt(0, 2) === 0 ? 'asc' : 'desc';
    const step = direction === 'asc' ? 1 : -1;

    let caseType = 'peace';
    let anchorSeat = null;
    let includeAnchor = true;

    if (deadLastNightSeats.length === 0) {
      // 平安夜: random starting seat among alive players + random direction (rolled seat speaks 1st)
      caseType = 'peace';
      anchorSeat = aliveSeats[crypto.randomInt(0, aliveSeats.length)];
      includeAnchor = true;
    } else if (deadLastNightSeats.length === 1) {
      // 单死: anchored on the 1 killed seat, only roll direction (adjacent alive seat speaks 1st)
      caseType = 'single_death';
      anchorSeat = deadLastNightSeats[0];
      includeAnchor = false;
    } else {
      // 双死 / 多死: random starting seat among alive seats only (excluding eliminated) + random direction
      caseType = 'multi_death';
      anchorSeat = aliveSeats[crypto.randomInt(0, aliveSeats.length)];
      includeAnchor = true;
    }

    const order = [];
    if (includeAnchor && aliveSet.has(anchorSeat)) {
      order.push(anchorSeat);
    }
    let current = anchorSeat;
    for (let i = 1; i < totalSeats; i++) {
      current = ((current - 1 + step + totalSeats) % totalSeats) + 1;
      if (aliveSet.has(current)) {
        order.push(current);
      }
    }

    const startSeat = order[0];
    const startPlayer = room.slots[startSeat - 1];

    room.speakingOrder = {
      caseType,
      deadSeats: deadLastNightSeats,
      anchorSeat,
      startSeat,
      startPlayerName: startPlayer ? startPlayer.name : `座号 ${startSeat}`,
      direction,
      order,
      round: room.round || 1
    };

    console.log(`[Speaking Order] Room ${roomId}: case=${caseType}, start=#${startSeat}, dir=${direction}, order=${order.join('->')}`);
    io.to(roomId).emit('room_update', room);
  });

  socket.on('werewolf_kill', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_WEREWOLVES') return;
    const player = room.players.find(p => p.id === socket.id);
    if (WOLF_GROUP_ROLES.includes(player?.gameRole?.name) || (room.isSimulation && socket.id === room.creator)) {
      const target = room.players.find(p => p.id === targetId);
      if (target && (target.gameRole?.name === '狼王' || target.gameRole?.name === '混沌之魔')) {
        console.warn(`[Warning] Attempted to kill ${target.gameRole.name} (${target.name}). Action blocked.`);
        return;
      }
      room.nightActions.killed = targetId;
      const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
      logNightAction(room, `狼人擊殺：#${spot} 玩家`);
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('seer_verify', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_SEER') return;
    const player = room.players.find(p => p.id === socket.id);
    if (player?.gameRole?.name === '預言家' || (room.isSimulation && socket.id === room.creator)) {
      const target = room.players.find(p => p.id === targetId);
      const swappedTargetId = getSwappedTarget(room, targetId);
      const swappedTarget = room.players.find(p => p.id === swappedTargetId);
      if (target && swappedTarget) {
        const spot = room.slots.findIndex(s => s?.id === targetId) + 1;
        const align = swappedTarget.gameRole.alignment;
        logNightAction(room, `預言家查驗：#${spot} 玩家 (結果：${align === 'Bad' ? '壞人' : '好人'})`);
        socket.emit('verify_result', { name: target.name, alignment: align });
      }
    }
  });

  socket.on('witch_action', ({ roomId, action, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_WITCH') return;
    const player = room.players.find(p => p.id === socket.id);
    if (player?.gameRole?.name === '女巫' || (room.isSimulation && socket.id === room.creator)) {
      if (action === 'save') {
        room.nightActions.saved = true;
        logNightAction(room, `女巫救人：是`);
      }
      if (action === 'poison') {
        room.nightActions.poisoned = targetId;
        const target = room.players.find(p => p.id === targetId);
        const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
        logNightAction(room, `女巫毒殺：#${spot} 玩家`);
      }
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('guard_protect', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_GUARD') return;
    room.nightActions.guarded = targetId;
    if (targetId) {
      const target = room.players.find(p => p.id === targetId);
      const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
      logNightAction(room, `守衛守護：#${spot} 玩家`);
    } else {
      logNightAction(room, `守衛守護：空守`);
    }
    io.to(roomId).emit('room_update', room);
  });

  socket.on('dream_link', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_DREAMCATCHER') return;
    room.nightActions.dreaming = targetId;
    if (targetId) {
      const target = room.players.find(p => p.id === targetId);
      const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
      logNightAction(room, `攝夢人攝夢：#${spot} 玩家`);
    } else {
      logNightAction(room, `攝夢人攝夢：空夢`);
    }
    io.to(roomId).emit('room_update', room);
  });

  socket.on('magician_swap', ({ roomId, targets }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_MAGICIAN') return;
    
    // Validate target length and that they are alive
    if (!Array.isArray(targets) || targets.length !== 2 || targets[0] === targets[1]) return;
    const p1 = room.players.find(p => p.id === targets[0]);
    const p2 = room.players.find(p => p.id === targets[1]);
    if (!p1 || !p2 || !p1.gameRole.isAlive || !p2.gameRole.isAlive) return;

    // Validate they haven't been swapped before
    if (!room.swappedIds) room.swappedIds = [];
    if (room.swappedIds.includes(targets[0]) || room.swappedIds.includes(targets[1])) {
      console.warn(`[Warning] Attempted to swap already-swapped players. Action blocked.`);
      return;
    }

    room.nightActions.magicianSwaps = targets;
    room.swappedIds.push(targets[0], targets[1]);
    const spot1 = room.slots.findIndex(s => s?.id === targets[0]) + 1;
    const spot2 = room.slots.findIndex(s => s?.id === targets[1]) + 1;
    logNightAction(room, `魔術師交換：#${spot1} 和 #${spot2} 玩家`);
    io.to(roomId).emit('room_update', room);
  });

  socket.on('psychic_verify', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || (room.phase !== 'NIGHT_PSYCHIC' && room.phase !== 'NIGHT_GARGOYLE')) return;
    const target = room.players.find(p => p.id === targetId);
    const swappedTargetId = getSwappedTarget(room, targetId);
    const swappedTarget = room.players.find(p => p.id === swappedTargetId);
    if (target && swappedTarget) {
      let roleNameToShow = swappedTarget.gameRole.name;
      if (room.phase === 'NIGHT_PSYCHIC' && swappedTarget.gameRole.name === '機械狼') {
        roleNameToShow = swappedTarget.gameRole.learnedRole || '機械狼';
      }
      const spot = room.slots.findIndex(s => s?.id === targetId) + 1;
      const label = room.phase === 'NIGHT_GARGOYLE' ? '石像鬼查驗' : '通靈師查驗';
      logNightAction(room, `${label}：#${spot} 玩家 (結果：${roleNameToShow})`);
      socket.emit('verify_result', { name: target.name, alignment: swappedTarget.gameRole.alignment, roleName: roleNameToShow });
    }
  });

  socket.on('nightmare_fear', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_NIGHTMARE') return;
    room.nightActions.feared = targetId;
    const target = room.players.find(p => p.id === targetId);
    const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
    logNightAction(room, `夢魘恐懼：#${spot} 玩家`);
    io.to(roomId).emit('room_update', room);
  });

  socket.on('mech_learn', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_MECHANICAL_WOLF') return;
    const target = room.players.find(p => p.id === targetId);
    const swappedTargetId = getSwappedTarget(room, targetId);
    const swappedTarget = room.players.find(p => p.id === swappedTargetId);
    if (target && swappedTarget) {
      let player = room.players.find(p => p.id === socket.id);
      if (room.isSimulation && socket.id === room.creator) {
        player = room.players.find(p => p.gameRole?.name === '機械狼');
      }
      if (player) {
        player.gameRole.learnedRole = swappedTarget.gameRole.name;
        socket.emit('verify_result', { name: target.name, alignment: swappedTarget.gameRole.alignment, roleName: swappedTarget.gameRole.name });
      }
      const spot = room.slots.findIndex(s => s?.id === targetId) + 1;
      logNightAction(room, `機械狼學習：#${spot} 玩家 (${swappedTarget.gameRole.name})`);
      socket.emit('game_log', `你成功學習了 ${target.name} 的技能 (${swappedTarget.gameRole.name})`);
    }
  });

  socket.on('hunter_hunt', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_DEMON_HUNTER') return;
    room.nightActions.hunted = targetId;
    const target = room.players.find(p => p.id === targetId);
    const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '空';
    logNightAction(room, `獵魔人狩獵：#${spot} 玩家`);
    io.to(roomId).emit('room_update', room);
  });
  socket.on('awakened_seer_verify', ({ roomId, targets }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_AWAKENED_SEER' || !targets || targets.length !== 2) return;
    
    const target1 = room.players.find(p => p.id === targets[0]);
    const target2 = room.players.find(p => p.id === targets[1]);
    
    const swappedId1 = getSwappedTarget(room, targets[0]);
    const swappedId2 = getSwappedTarget(room, targets[1]);
    
    const swappedTarget1 = room.players.find(p => p.id === swappedId1);
    const swappedTarget2 = room.players.find(p => p.id === swappedId2);
    
    if (target1 && target2 && swappedTarget1 && swappedTarget2) {
      const isGood1 = swappedTarget1.gameRole.alignment === 'Good';
      const isGood2 = swappedTarget2.gameRole.alignment === 'Good';
      
      const finalAlignment = (isGood1 && isGood2) ? 'Good' : 'Bad';
      
      const spot1 = room.slots.findIndex(s => s?.id === targets[0]) + 1;
      const spot2 = room.slots.findIndex(s => s?.id === targets[1]) + 1;
      logNightAction(room, `覺醒預言家查驗：#${spot1} 和 #${spot2} 玩家 (結果：${finalAlignment === 'Good' ? '好人' : '壞人'})`);
      
      socket.emit('verify_result', { 
        name: `${target1.name} 和 ${target2.name}`, 
        alignment: finalAlignment
      });
    }
  });

  socket.on('awakened_wolf_king_pass_claw', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_AWAKENED_WOLF_KING') return;
    
    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '覺醒狼王');
    }
    
    const teammate = room.players.find(p => p.id === targetId);
    if (actor && teammate && actor.gameRole.claws > 0) {
      teammate.gameRole.claws = (teammate.gameRole.claws || 0) + 1;
      actor.gameRole.claws--;
      const teammateSpot = room.slots.findIndex(s => s?.id === targetId) + 1;
      logNightAction(room, `覺醒狼王傳爪：#${teammateSpot} 玩家`);
      console.log(`[Awakened Wolf King] Passed claw to ${teammate.name}. Teammate claws: ${teammate.gameRole.claws}, Actor claws: ${actor.gameRole.claws}`);
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('awakened_wolf_king_self_kill', ({ roomId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_AWAKENED_WOLF_KING') return;
    
    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '覺醒狼王');
    }
    
    if (actor) {
      room.nightActions.killed = actor.id;
      const spot = room.slots.findIndex(s => s?.id === actor.id) + 1;
      logNightAction(room, `覺醒狼王自刀：#${spot} 玩家`);
      console.log(`[Awakened Wolf King] Self killed: ${actor.name}`);
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('awakened_hidden_wolf_mimic', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_AWAKENED_HIDDEN_WOLF') return;
    
    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '覺醒隱狼');
    }
    
    const target = room.players.find(p => p.id === targetId);
    const swappedId = getSwappedTarget(room, targetId);
    const swappedTarget = room.players.find(p => p.id === swappedId);
    
    if (actor && target && swappedTarget) {
      actor.gameRole.mimickedFrom = swappedTarget.gameRole.name;
      const spot = room.slots.findIndex(s => s?.id === targetId) + 1;
      logNightAction(room, `覺醒隱狼模仿：#${spot} 玩家 (${swappedTarget.gameRole.name})`);
      console.log(`[Awakened Hidden Wolf] Mimicked ${target.name} (${swappedTarget.gameRole.name})`);
      io.to(roomId).emit('room_update', room);
    }
  });

  socket.on('scent_phantom_bind', ({ roomId, targets }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_SCENT_PHANTOM' || !targets || targets.length !== 2) return;
    
    room.nightActions.scentPhantomBonds = targets;
    const spot1 = room.slots.findIndex(s => s?.id === targets[0]) + 1;
    const spot2 = room.slots.findIndex(s => s?.id === targets[1]) + 1;
    logNightAction(room, `尋香魅影綁定：#${spot1} 和 #${spot2} 玩家`);
    console.log(`[Scent Phantom] Bound: ${targets.join(' and ')}`);
    io.to(roomId).emit('room_update', room);
  });

  // --- CHAOS DEMON: Death Info Swap ---
  socket.on('chaos_demon_swap', ({ roomId, targets }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_CHAOS_DEMON') return;
    if (!Array.isArray(targets) || targets.length !== 2 || targets[0] === targets[1]) return;

    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '混沌之魔');
    }
    if (!actor || actor.gameRole?.name !== '混沌之魔') return;

    // Must not already be used
    if (room.nightActions.chaosDemonUsed) return;

    // Both targets must be alive
    const p1 = room.players.find(p => p.id === targets[0] && p.gameRole?.isAlive);
    const p2 = room.players.find(p => p.id === targets[1] && p.gameRole?.isAlive);
    if (!p1 || !p2) return;

    room.nightActions.chaosDemonSwap = targets;
    const spot1 = room.slots.findIndex(s => s?.id === targets[0]) + 1;
    const spot2 = room.slots.findIndex(s => s?.id === targets[1]) + 1;
    // Log the raw action (audit trail)
    logNightAction(room, `混沌之魔死亡信息置換：#${spot1} 和 #${spot2} 玩家`);
    console.log(`[Chaos Demon] Swap registered: ${targets.join(' <-> ')}`);
    io.to(roomId).emit('room_update', room);
  });

  socket.on('chaos_demon_skip', ({ roomId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_CHAOS_DEMON') return;
    logNightAction(room, `混沌之魔：跳過置換`);
    io.to(roomId).emit('room_update', room);
  });

  // --- SPIRIT DEER ---
  socket.on('spirit_deer_action', ({ roomId, action }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_SPIRIT_DEER') return;

    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '灵鹿');
    }
    if (!actor || actor.gameRole?.name !== '灵鹿') return;

    if (action === 'activate') {
      // Can only activate if passive is still alive and active not yet used
      if (room.nightActions.spiritDeerActiveUsed || !room.nightActions.spiritDeerPassiveAlive) return;
      room.nightActions.spiritDeerActivatedThisNight = true;
      room.nightActions.spiritDeerActiveUsed = true;
      logNightAction(room, `灵鹿：發動平安夜主動技能`);
    } else {
      logNightAction(room, `灵鹿：選擇不發動主動技能`);
    }
    io.to(roomId).emit('room_update', room);
  });

  // --- JUDGE ---
  socket.on('judge_action', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_JUDGE') return;
    if (room.nightActions.judgeUsed) return;

    let actor = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      actor = room.players.find(p => p.gameRole?.name === '审判官');
    }
    if (!actor || actor.gameRole?.name !== '审判官') return;

    // Skill is consumed on activation (whether or not target is selected)
    room.nightActions.judgeUsed = true;
    room.nightActions.judgeTarget = targetId || null;

    if (targetId) {
      const target = room.players.find(p => p.id === targetId);
      const spot = target ? (room.slots.findIndex(s => s?.id === targetId) + 1) : '?';
      logNightAction(room, `审判官：審判 #${spot} 玩家`);
    } else {
      logNightAction(room, `审判官：三方未達成一致，無人被審判`);
    }
    io.to(roomId).emit('room_update', room);
  });

  socket.on('judge_skip', ({ roomId }) => {
    const room = rooms[roomId];
    if (!room || room.phase !== 'NIGHT_JUDGE') return;
    // Skipping does NOT consume the judge skill
    logNightAction(room, `审判官：本夜選擇不發動審判技能`);
    io.to(roomId).emit('room_update', room);
  });

  // --- REACTIVE HUNTER / WOLF KING GUNSHOT (with Spirit Deer Passive Check) ---
  socket.on('hunter_shoot', ({ roomId, targetId, shooterId }) => {
    const room = rooms[roomId];
    if (!room) return;

    let shooter = room.players.find(p => p.id === socket.id);
    if (room.isSimulation && socket.id === room.creator) {
      shooter = shooterId
        ? room.players.find(p => p.id === shooterId)
        : room.players.find(p => p.gameRole && !p.gameRole.isAlive && p.gameRole.canShoot && !p.gameRole.hasShot);
    }

    if (!shooter || !shooter.gameRole || shooter.gameRole.isAlive || !shooter.gameRole.canShoot || shooter.gameRole.hasShot) {
      return;
    }

    shooter.gameRole.hasShot = true;
    shooter.gameRole.canShoot = false;

    if (!targetId) {
      io.to(roomId).emit('game_log', `${shooter.gameRole.name} ${shooter.name} 選擇不開槍。`);
      io.to(roomId).emit('room_update', room);
      return;
    }

    const target = room.players.find(p => p.id === targetId && p.gameRole?.isAlive);
    if (!target) {
      io.to(roomId).emit('room_update', room);
      return;
    }

    const targetSpot = room.slots.findIndex(s => s?.id === targetId) + 1;
    const isHunterShot = shooter.gameRole.name === '獵人';

    // Spirit Deer passive shield blocks Hunter reactive gunshot
    if (isHunterShot && target.gameRole.name === '灵鹿' && room.nightActions?.spiritDeerPassiveAlive) {
      room.nightActions.spiritDeerPassiveAlive = false;
      room.nightActions.spiritDeerActiveUsed = true;
      const msg = `灵鹿被動技能觸發：成功抵禦獵人槍殺（#${targetSpot} ${target.name} 存活），被動永久消耗，主動技能同時失效`;
      if (room.nightHistory && room.nightHistory.length > 0) {
        room.nightHistory[room.nightHistory.length - 1].actions.push(msg);
      }
      io.to(roomId).emit('game_log', msg);
      io.to(roomId).emit('room_update', room);
      return;
    }

    target.gameRole.isAlive = false;
    const shotMsg = `${shooter.gameRole.name} 開槍帶走了 #${targetSpot} ${target.name}！`;
    if (room.nightHistory && room.nightHistory.length > 0) {
      room.nightHistory[room.nightHistory.length - 1].actions.push(shotMsg);
    }
    io.to(roomId).emit('game_log', shotMsg);

    const partner = checkPhantomBondDeath(room, target.id);
    if (partner) {
      partner.gameRole.canShoot = false;
      io.to(roomId).emit('game_log', `【生死連結】玩家 ${partner.name} 隨之出局！`);
    }

    io.to(roomId).emit('room_update', room);
  });
  socket.on('knight_duel', ({ roomId, targetId }) => {
    const room = rooms[roomId];
    if (!room || room.status !== 'DAY') return;
    const player = room.players.find(p => p.id === socket.id);
    const isSimulation = room.isSimulation && player.isCreator;
    
    const actor = isSimulation ? room.players.find(p => p.gameRole?.name === '騎士') : player;
    if (actor?.gameRole?.name === '騎士' && actor.gameRole.isAlive) {
      const target = room.players.find(p => p.id === targetId);
      if (target && target.gameRole.isAlive) {
        console.log(`[Knight Duel] ${actor.name} duels ${target.name}`);
        if (target.gameRole.alignment === 'Bad') {
          target.gameRole.isAlive = false;
          io.to(roomId).emit('game_log', `騎士決鬥成功！狼人 ${target.name} 被斬殺。`);
          
          const hasWolfClaw = target.gameRole.claws > 0;
          if (target.gameRole.name === '獵人' || target.gameRole.name === '狼王' || target.gameRole.name === '覺醒狼王' || hasWolfClaw) {
            target.gameRole.canShoot = true;
          }
          
          const partner = checkPhantomBondDeath(room, target.id);
          if (partner) {
            partner.gameRole.canShoot = false;
            io.to(roomId).emit('game_log', `【生死連結】玩家 ${partner.name} 隨之出局！`);
          }
          
          startNight(roomId);
        } else {
          actor.gameRole.isAlive = false;
          io.to(roomId).emit('game_log', `騎士決鬥失敗！騎士 ${actor.name} 以死謝罪。`);
          
          const hasWolfClaw = actor.gameRole.claws > 0;
          if (actor.gameRole.name === '獵人' || actor.gameRole.name === '狼王' || actor.gameRole.name === '覺醒狼王' || hasWolfClaw) {
            actor.gameRole.canShoot = true;
          }
          
          const partner = checkPhantomBondDeath(room, actor.id);
          if (partner) {
            partner.gameRole.canShoot = false;
            io.to(roomId).emit('game_log', `【生死連結】玩家 ${partner.name} 隨之出局！`);
          }
        }
        io.to(roomId).emit('room_update', room);
      }
    }
  });

  socket.on('request_night_history', (roomId) => {
    const room = rooms[roomId];
    if (room && room.creator === socket.id) {
      socket.emit('night_history_data', room.nightHistory || []);
    }
  });

  socket.on('toggle_ready', (roomId) => {
    const room = rooms[roomId];
    if (room) {
      const player = room.players.find(p => p.id === socket.id);
      if (player) { player.ready = !player.ready; io.to(roomId).emit('room_update', room); }
    }
  });

  socket.on('leave_room', (roomId) => {
    const room = rooms[roomId];
    if (room) {
      const player = room.players.find(p => p.id === socket.id);
      if (player) {
        const tokenTimerKey = `${roomId}_${player.clientToken || player.name}`;
        const nameTimerKey = `${roomId}_${player.name}`;
        [tokenTimerKey, nameTimerKey].forEach(key => {
          if (disconnectTimers[key]) {
            clearTimeout(disconnectTimers[key]);
            delete disconnectTimers[key];
          }
        });
        if (player.spot !== null) room.slots[player.spot] = null;
        room.players = room.players.filter(p => p.id !== socket.id);
        socket.leave(roomId);
        if (room.players.length === 0) {
          clearAbandonedRoomTimer(roomId);
          delete rooms[roomId];
        } else {
          if (room.creator === socket.id) {
            const nextHuman = room.players.find(pl => !pl.isMock);
            if (nextHuman) {
              room.creator = nextHuman.id;
              room.creatorName = nextHuman.name;
              room.creatorToken = nextHuman.clientToken || null;
              nextHuman.isCreator = true;
            }
          }
          io.to(roomId).emit('room_update', room);
        }
      }
    }
  });

  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const pIdx = room.players.findIndex(p => p.id === socket.id);
      if (pIdx !== -1) {
        const p = room.players[pIdx];
        if (p.isMock) {
          if (p.spot !== null) room.slots[p.spot] = null;
          room.players.splice(pIdx, 1);
          if (room.players.length === 0) {
            clearAbandonedRoomTimer(roomId);
            delete rooms[roomId];
          } else io.to(roomId).emit('room_update', room);
          continue;
        }

        p.isOffline = true;
        io.to(roomId).emit('room_update', room);

        // Always monitor for completely abandoned rooms (all humans offline for 30m)
        scheduleAbandonedRoomCheck(roomId);

        // During an active game (STARTED / NIGHT / DAY), NEVER kick players for switching tabs or locking phones
        if (room.status !== 'LOBBY') {
          console.log(`[Disconnection] Player ${p.name} went offline during active game (${room.status}) in room ${roomId}. Preserving seat for reconnect.`);
          continue;
        }

        console.log(`[Disconnection] Player ${p.name} disconnected in LOBBY of room ${roomId}. Starting ${LOBBY_DISCONNECT_GRACE_PERIOD / 1000}s grace period.`);
        const timerKey = `${roomId}_${p.clientToken || p.name}`;
        if (disconnectTimers[timerKey]) clearTimeout(disconnectTimers[timerKey]);

        disconnectTimers[timerKey] = setTimeout(() => {
          const r = rooms[roomId];
          if (r && r.status === 'LOBBY') {
            const idx = r.players.findIndex(player => (p.clientToken ? player.clientToken === p.clientToken : player.name === p.name));
            if (idx !== -1 && r.players[idx].isOffline) {
              const playerToRemove = r.players[idx];
              console.log(`[Disconnection] Lobby grace period expired for ${playerToRemove.name} in room ${roomId}. Removing from room.`);
              
              if (playerToRemove.spot !== null) r.slots[playerToRemove.spot] = null;
              r.players.splice(idx, 1);

              if (r.players.length === 0 || (r.creator === playerToRemove.id && r.isSimulation)) {
                clearAbandonedRoomTimer(roomId);
                delete rooms[roomId];
              } else {
                if (r.creator === playerToRemove.id) {
                  const nextHuman = r.players.find(pl => !pl.isMock);
                  if (nextHuman) {
                    r.creator = nextHuman.id;
                    r.creatorName = nextHuman.name;
                    r.creatorToken = nextHuman.clientToken || null;
                    nextHuman.isCreator = true;
                  }
                }
                io.to(roomId).emit('room_update', r);
              }
            }
          }
          delete disconnectTimers[timerKey];
        }, LOBBY_DISCONNECT_GRACE_PERIOD);
      }
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => { console.log(`Server running on port ${PORT}`); });
