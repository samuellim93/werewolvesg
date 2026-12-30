import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import CustomModeModal from './CustomModeModal';

function Lobby({ user, onLogout, onCreateRoom, onJoinRoom, onOpenVotes }) {
  const [searchId, setSearchId] = useState('');
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customModalPax, setCustomModalPax] = useState(12);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lobbyActionTab, setLobbyActionTab] = useState('join');
  const [selectedPaxTab, setSelectedPaxTab] = useState(12);

  const openCustomModal = (pax = 12) => {
    setCustomModalPax(pax);
    setShowCustomModal(true);
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const PAX_TABS = [9, 10, 11, 12];

  const GAME_MODES = [
    {
      id: 'chaos-demon-judge',
      pax: 12,
      name: '混沌之魔 vs 审判官 · 12 人場',
      description: '配置：混沌之魔、3 狼人、預言家、灵鹿、审判官、獵人、4 平民。全新陣營博弈：死亡信息置換、平安夜守護與審判對決。',
      serverMode: '混沌审判'
    },
    {
      id: 'scent-phantom-awakened-seer',
      pax: 12,
      name: '尋香識命 · 12 人場',
      description: '配置：尋香魅影、3 狼人、覺醒預言家、女巫、獵人、守衛、4 平民。尋香魅影首夜隨機知曉一名狼人位置。',
      serverMode: '尋香識命'
    },
    {
      id: 'pre-witch-hunter-idiot',
      pax: 12,
      name: '預女獵白 · 標準 12 人場',
      description: '最經典的競技板子，博弈平衡性極佳。',
      serverMode: '預女獵白'
    },
    {
      id: 'wolf-king-dreamcatcher',
      pax: 12,
      name: '狼王 & 攝夢人 · 12 人場',
      description: '狼王帶隊，攝夢人守護夢境。',
      serverMode: '狼王攝夢人'
    },
    {
      id: 'mech-wolf-psychic',
      pax: 12,
      name: '機械狼 vs 通女獵守 · 12 人場',
      description: '機械狼學習技能，通靈師洞察真偽。',
      serverMode: '機械狼通女獵守'
    },
    {
      id: 'pre-witch-hunter',
      pax: 9,
      name: '預女獵 · 標準 9 人場',
      description: '快節奏經典局，適合新老玩家快速上手。',
      serverMode: '預女獵'
    }
  ];

  const filteredModes = GAME_MODES.filter(mode => mode.pax === selectedPaxTab);

  return (
    <>
      {createPortal(
        <div className="lobby-bg-layer" aria-hidden="true">
          <img src="/background.jpg" alt="" className="lobby-bg-image" />
          <div className="lobby-bg-overlay" />
        </div>,
        document.body
      )}
      <div className="card card-wide dashboard lobby-glass-card">
      <div className="lobby-header">
        <img
          src="/logo.png"
          alt="Wolf Logo"
          className="lobby-logo"
        />
        <button
          type="button"
          className="hamburger-btn"
          aria-label="打开菜单"
          onClick={() => setDrawerOpen(true)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>

      {drawerOpen && createPortal(
        <div className="drawer-overlay" onClick={() => setDrawerOpen(false)}>
          <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-top">
              <div className="drawer-top-bar">
                <img src="/logo.png" alt="Wolf Logo" className="drawer-logo" />
                <button
                  type="button"
                  className="drawer-close-btn"
                  aria-label="关闭菜单"
                  onClick={() => setDrawerOpen(false)}
                >
                  &times;
                </button>
              </div>
              <div className="drawer-profile">
                <p className="drawer-welcome">欢迎回来, <strong>{user.name}</strong></p>
                <span className="drawer-badge">
                  {user.role_type === 'guest' ? '访客 Guest' : '成员 Member'}
                </span>
              </div>
            </div>

            <nav className="drawer-nav">
              <button
                type="button"
                className="drawer-item"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenVotes();
                }}
              >
                <span>Vote 投票笔记</span>
              </button>
            </nav>

            <div className="drawer-footer">
              <button
                type="button"
                className="btn btn-secondary drawer-logout-btn"
                onClick={() => {
                  setDrawerOpen(false);
                  onLogout();
                }}
              >
                退出登录
              </button>
            </div>
          </aside>
        </div>,
        document.body
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginBottom: '40px' }}>
        
        {/* 🚪 Unified Join Room / Custom Mode Tabbed Card */}
        <div className="card lobby-tabs-card">
          <div className="lobby-tabs-bar">
            <button
              type="button"
              className={`lobby-tab-btn ${lobbyActionTab === 'join' ? 'active' : ''}`}
              onClick={() => setLobbyActionTab('join')}
            >
              加入现有房间
            </button>
            <button
              type="button"
              className={`lobby-tab-btn ${lobbyActionTab === 'custom' ? 'active' : ''}`}
              onClick={() => setLobbyActionTab('custom')}
            >
              自定義模式
            </button>
          </div>

          <div className="lobby-tab-body">
            {lobbyActionTab === 'join' ? (
              <div className="lobby-join-row">
                <div className="login-input-wrap" style={{ flex: 1, minWidth: '140px' }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={4}
                    placeholder="E.g. 9999"
                    value={searchId}
                    onChange={(e) => setSearchId(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchId.length === 4) onJoinRoom(searchId);
                    }}
                    style={{ textAlign: 'center', fontSize: '1.15rem', letterSpacing: '2px' }}
                  />
                  <span className="login-bracket login-bracket-tl" aria-hidden="true" />
                  <span className="login-bracket login-bracket-br" aria-hidden="true" />
                </div>
                <button
                  className="btn btn-secondary btn-fit"
                  style={{ margin: 0 }}
                  disabled={searchId.length !== 4}
                  onClick={() => { if (searchId.length === 4) onJoinRoom(searchId); }}
                >
                  立即加入
                </button>
              </div>
            ) : (
              <button
                className="btn btn-primary btn-fit"
                style={{ margin: '0 auto' }}
                onClick={() => openCustomModal(12)}
              >
                開啟自定義配置
              </button>
            )}
          </div>
        </div>

        {/* 🃏 Game Modes Section (4 Pax Tabs Side by Side) */}
        <div className="card lobby-tabs-card">
          <div className="lobby-pax-tabs-bar">
            {PAX_TABS.map(pax => (
              <button
                key={pax}
                type="button"
                className={`lobby-tab-btn lobby-pax-tab-btn ${selectedPaxTab === pax ? 'active' : ''}`}
                onClick={() => setSelectedPaxTab(pax)}
              >
                {pax} 人局
              </button>
            ))}
          </div>

          <div className="lobby-modes-body">
            {filteredModes.length > 0 ? (
              filteredModes.map(mode => (
                <div key={mode.id} className="lobby-mode-item">
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <h3 style={{ marginBottom: '8px', fontSize: '1.15rem' }}>模式：{mode.name}</h3>
                    <p style={{ fontSize: '0.9rem', color: 'var(--text-dim)', lineHeight: '1.5' }}>{mode.description}</p>
                  </div>
                  <button className="btn btn-primary btn-fit" style={{ margin: 0 }} onClick={() => onCreateRoom(mode.serverMode)}>创建房间</button>
                </div>
              ))
            ) : (
              <div className="lobby-modes-empty">
                <p style={{ fontSize: '0.9rem', color: 'var(--text-dim)', marginBottom: '16px' }}>
                  暫無 {selectedPaxTab} 人預設板子，敬請期待...
                </p>
                <button
                  className="btn btn-primary btn-fit"
                  style={{ margin: '0 auto' }}
                  onClick={() => openCustomModal(selectedPaxTab)}
                >
                  使用自定義模式 ({selectedPaxTab} 人)
                </button>
              </div>
            )}
          </div>
        </div>

      </div>
      {showCustomModal && (
        <CustomModeModal 
          initialPax={customModalPax}
          onClose={() => setShowCustomModal(false)}
          onCreateRoom={(mode, config) => {
            setShowCustomModal(false);
            onCreateRoom(mode, config);
          }}
        />
      )}
      </div>
    </>
  );
}

export default Lobby;
