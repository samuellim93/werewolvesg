import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import Lobby from './Lobby';
import Room from './Room';
import VoteNotes from './VoteNotes';
import GameView from './GameView';
import './index.css';

const CLIENT_TOKEN_KEY = 'werewolf_client_token';
const SESSION_KEY = 'werewolf_session';

function getOrCreateClientToken() {
  try {
    let token = localStorage.getItem(CLIENT_TOKEN_KEY);
    if (!token) {
      token = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : `tok-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      localStorage.setItem(CLIENT_TOKEN_KEY, token);
    }
    return token;
  } catch {
    return `tok-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }
}

function loadSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

const CLIENT_TOKEN = getOrCreateClientToken();

const socket = io(import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001', {
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000
});

function App() {
  const initialSession = loadSavedSession();
  const [isLoggedIn, setIsLoggedIn] = useState(Boolean(initialSession?.user));
  const [userData, setUserData] = useState(initialSession?.user || null);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [activeTab, setActiveTab] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [error, setError] = useState('');
  const [isDisconnected, setIsDisconnected] = useState(false);

  // Game States
  const [role, setRole] = useState(null);
  const [voteNotes, setVoteNotes] = useState([{ day: 1, text: '' }]);
  const [showVoteNotes, setShowVoteNotes] = useState(false);

  const userRef = useRef(userData);
  const roomIdRef = useRef(initialSession?.roomId || null);

  useEffect(() => {
    userRef.current = userData;
  }, [userData]);

  useEffect(() => {
    const attemptRejoin = () => {
      const activeUser = userRef.current;
      const activeRoomId = roomIdRef.current;
      if (activeUser && activeRoomId && socket.connected) {
        socket.emit('join_room', {
          roomId: activeRoomId,
          user: { ...activeUser, id: socket.id },
          clientToken: CLIENT_TOKEN,
          isAutoRejoin: true
        });
      }
    };

    const handleConnect = () => {
      setIsDisconnected(false);
      if (userRef.current) {
        setUserData(prev => (prev ? { ...prev, id: socket.id } : prev));
      }
      attemptRejoin();
    };

    const handleDisconnect = () => {
      setIsDisconnected(true);
    };

    const handleWakeup = () => {
      if (document.visibilityState === 'hidden') return;
      if (!socket.connected) {
        setIsDisconnected(true);
        socket.connect();
      } else {
        attemptRejoin();
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);

    socket.on('login_success', (data) => {
      userRef.current = data;
      setUserData(data);
      setIsLoggedIn(true);
      setUsername('');
      setPassword('');
      setGuestName('');
      saveSession({ user: data, roomId: roomIdRef.current });
    });

    socket.on('room_update', (room) => {
      setCurrentRoom(room);
      roomIdRef.current = room.id;
      if (userRef.current) {
        saveSession({ user: { ...userRef.current, id: socket.id }, roomId: room.id });
      }
    });

    socket.on('room_not_found', () => {
      roomIdRef.current = null;
      setCurrentRoom(null);
      setRole(null);
      if (userRef.current) {
        saveSession({ user: userRef.current, roomId: null });
      }
      setError('房间已结束或不存在，已返回大厅。');
      setTimeout(() => setError(''), 3000);
    });

    socket.on('assign_role', (roleData) => {
      setRole(roleData);
    });

    socket.on('error', (msg) => {
      setError(msg);
      setTimeout(() => setError(''), 3000);
    });

    document.addEventListener('visibilitychange', handleWakeup);
    window.addEventListener('pageshow', handleWakeup);
    window.addEventListener('online', handleWakeup);

    // If socket is already connected on mount (e.g. after iOS tab reload), rejoin immediately
    if (socket.connected) {
      attemptRejoin();
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('login_success');
      socket.off('room_update');
      socket.off('room_not_found');
      socket.off('assign_role');
      socket.off('error');
      document.removeEventListener('visibilitychange', handleWakeup);
      window.removeEventListener('pageshow', handleWakeup);
      window.removeEventListener('online', handleWakeup);
    };
  }, []);

  const handleLogin = (e) => {
    e.preventDefault();
    if (username && password) {
      socket.emit('login', { type: 'standard', username, password });
    }
  };

  const handleGuestLogin = (e) => {
    e.preventDefault();
    if (guestName) {
      socket.emit('login', { type: 'guest', name: guestName });
    }
  };

  const createRoom = (mode = '預女獵白', config = null) => {
    socket.emit('create_room', { user: userData, mode, config, clientToken: CLIENT_TOKEN });
  };

  const joinRoom = (roomId) => {
    socket.emit('join_room', { roomId, user: userData, clientToken: CLIENT_TOKEN });
  };

  const handleLogout = () => {
    if (currentRoom) {
      socket.emit('leave_room', currentRoom.id);
    }
    roomIdRef.current = null;
    userRef.current = null;
    saveSession(null);
    setIsLoggedIn(false);
    setUserData(null);
    setCurrentRoom(null);
    setRole(null);
  };

  const leaveRoom = () => {
    if (currentRoom) {
      socket.emit('leave_room', currentRoom.id);
      roomIdRef.current = null;
      if (userRef.current) {
        saveSession({ user: userRef.current, roomId: null });
      }
      setCurrentRoom(null);
      setRole(null);
    }
  };

  const toggleReady = () => {
    if (currentRoom) {
      socket.emit('toggle_ready', currentRoom.id);
    }
  };

  const handleStartGame = (mode) => {
    if (currentRoom) {
      if (mode === 'simulate') {
        socket.emit('simulate_game', currentRoom.id);
      } else {
        socket.emit('start_game', currentRoom.id);
      }
    }
  };

  if (!isLoggedIn) {
    const wolfIcon = (
      <svg className="login-wolf-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4.5 4.5L8.2 8.2L12 7L15.8 8.2L19.5 4.5L18.6 11.4L20.5 14.2L16.8 16.5L12 20.5L7.2 16.5L3.5 14.2L5.4 11.4L4.5 4.5Z"
          stroke="#D7A754"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M8.4 12.2L10.3 13.1L8.8 13.7L8.4 12.2Z" fill="#FFB000" />
        <path d="M15.6 12.2L13.7 13.1L15.2 13.7L15.6 12.2Z" fill="#FFB000" />
        <path d="M10.4 16L12 17.3L13.6 16" stroke="#D7A754" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );

    const clawButtonDecor = (
      <>
        <span className="login-cta-diamond login-cta-diamond-left" aria-hidden="true" />
        <span className="login-cta-diamond login-cta-diamond-right" aria-hidden="true" />
        <svg className="login-cta-claw login-cta-claw-bl" viewBox="0 0 42 24" fill="none" aria-hidden="true">
          <path d="M4 22L14 10M11 22L22 9M19 22L29 12" stroke="rgba(96, 44, 4, 0.34)" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <svg className="login-cta-claw login-cta-claw-tr" viewBox="0 0 42 24" fill="none" aria-hidden="true">
          <path d="M13 2L23 14M20 2L31 15M28 2L38 12" stroke="rgba(96, 44, 4, 0.32)" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </>
    );

    return (
      <div className="login-screen">
        <img src="/background.jpg" alt="" className="login-bg-image" aria-hidden="true" />
        <div className="login-bg-overlay" aria-hidden="true" />

        <div className="login-shell">
          <div className="login-hero">
            <img src="/logo.png" alt="Wolf Logo" className="login-hero-logo" />
          </div>

          <div className="login-bottom-wrap">
            <div className="login-card">
              {/* Top-center gold diamond crest */}
              <div className="login-card-crest" aria-hidden="true">
                <svg viewBox="0 0 36 20" fill="none">
                  <path d="M18 1.5L26.5 10L18 18.5L9.5 10L18 1.5Z" fill="#0B0F19" stroke="#C89B3C" strokeWidth="1.4" />
                  <path d="M18 5.2L22.8 10L18 14.8L13.2 10L18 5.2Z" fill="#D4A244" />
                </svg>
              </div>
              <span className="login-card-corner login-card-corner-tl" aria-hidden="true" />
              <span className="login-card-corner login-card-corner-tr" aria-hidden="true" />

              <div className="login-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'login'}
                  className={`login-tab ${activeTab === 'login' ? 'active' : ''}`}
                  onClick={() => setActiveTab('login')}
                >
                  <span>Member</span>
                  {activeTab === 'login' && <span className="login-tab-indicator" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'guest'}
                  className={`login-tab ${activeTab === 'guest' ? 'active' : ''}`}
                  onClick={() => setActiveTab('guest')}
                >
                  <span>Guest</span>
                  {activeTab === 'guest' && <span className="login-tab-indicator" aria-hidden="true" />}
                </button>
              </div>

              <div className="login-card-body">
                {activeTab === 'login' ? (
                  <form onSubmit={handleLogin} className="login-form">
                    <div className="login-field-group">
                      <label className="login-label" htmlFor="login-username">
                        {wolfIcon}
                        <span>USERNAME</span>
                      </label>
                      <div className="login-input-wrap">
                        <input
                          id="login-username"
                          type="text"
                          className="login-input"
                          placeholder="Enter username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          required
                        />
                        <span className="login-bracket login-bracket-tl" aria-hidden="true" />
                        <span className="login-bracket login-bracket-br" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="login-field-group">
                      <label className="login-label" htmlFor="login-password">
                        <svg className="login-wolf-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <rect x="5" y="11" width="14" height="9.5" rx="2" stroke="#D7A754" strokeWidth="1.5" />
                          <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" stroke="#D7A754" strokeWidth="1.5" strokeLinecap="round" />
                          <circle cx="12" cy="15.5" r="1.2" fill="#FFB000" />
                        </svg>
                        <span>PASSWORD</span>
                      </label>
                      <div className="login-input-wrap">
                        <input
                          id="login-password"
                          type="password"
                          className="login-input"
                          placeholder="••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                        />
                        <span className="login-bracket login-bracket-tl" aria-hidden="true" />
                        <span className="login-bracket login-bracket-br" aria-hidden="true" />
                      </div>
                    </div>

                    <button type="submit" className="login-cta-btn">
                      {clawButtonDecor}
                      <span className="login-cta-text">Enter Castle</span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleGuestLogin} className="login-form">
                    <div className="login-field-group">
                      <label className="login-label" htmlFor="login-guest-name">
                        {wolfIcon}
                        <span>YOUR NAME</span>
                      </label>
                      <div className="login-input-wrap">
                        <input
                          id="login-guest-name"
                          type="text"
                          className="login-input"
                          placeholder="e.g. Wanderer"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          required
                        />
                        <span className="login-bracket login-bracket-tl" aria-hidden="true" />
                        <span className="login-bracket login-bracket-br" aria-hidden="true" />
                      </div>
                    </div>

                    <p className="login-helper-text">* Guests have limited access to the sanctuary.</p>

                    <button type="submit" className="login-cta-btn">
                      {clawButtonDecor}
                      <span className="login-cta-text">Login as Guest</span>
                    </button>
                  </form>
                )}
              </div>
            </div>

            <footer className="login-footer">
              <span>v2.0.5 • Sanctuary Server</span>
            </footer>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative' }}>
      {isDisconnected && isLoggedIn && (
        <div style={{
          position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)',
          background: 'rgba(20, 23, 31, 0.95)', border: '1px solid var(--amber-glow)',
          color: 'var(--amber-glow)', padding: '8px 20px', borderRadius: '999px',
          fontSize: '0.85rem', fontWeight: '600', zIndex: 4000,
          boxShadow: '0 6px 20px rgba(0,0,0,0.5)', whiteSpace: 'nowrap'
        }}>
          正在重新连接房间...
        </div>
      )}

      {error && (
        <div style={{ 
          position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)',
          background: '#ff4444', color: 'white', padding: '10px 30px', borderRadius: '5px',
          zIndex: 1000, boxShadow: '0 4px 10px rgba(0,0,0,0.3)'
        }}>
          {error}
        </div>
      )}
      
      {currentRoom ? (
        currentRoom.status === 'LOBBY' ? (
          <Room 
            room={currentRoom} 
            socket={socket} 
            onLeave={leaveRoom} 
            onToggleReady={toggleReady} 
            onStart={handleStartGame}
            onOpenVotes={() => setShowVoteNotes(true)}
          />
        ) : (
          <GameView 
            room={currentRoom} 
            socket={socket} 
            role={role} 
            onOpenVotes={() => setShowVoteNotes(true)}
          />
        )
      ) : (
        <Lobby user={userData} socket={socket} onCreateRoom={createRoom} onJoinRoom={joinRoom} onLogout={handleLogout} onOpenVotes={() => setShowVoteNotes(true)} />
      )}

      {showVoteNotes && (
        <VoteNotes 
          notes={voteNotes} 
          setNotes={setVoteNotes} 
          onClose={() => setShowVoteNotes(false)} 
        />
      )}
    </div>
  );
}

export default App;
