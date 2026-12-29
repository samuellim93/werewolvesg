import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import CustomModeModal from './CustomModeModal';

function Lobby({ user, onLogout, onCreateRoom, onJoinRoom, onOpenVotes }) {
  const [searchId, setSearchId] = useState('');
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const GAME_MODES = [
    {
      id: 'chaos-demon-judge',
      name: '混沌之魔 vs 审判官 · 12 人場',
      description: '配置：混沌之魔、3 狼人、預言家、灵鹿、审判官、獵人、4 平民。全新陣營博弈：死亡信息置換、平安夜守護與審判對決。',
      serverMode: '混沌审判'
    },
    {
      id: 'scent-phantom-awakened-seer',
      name: '尋香識命 · 12 人場',
      description: '配置：尋香魅影、3 狼人、覺醒預言家、女巫、獵人、守衛、4 平民。尋香魅影首夜隨機知曉一名狼人位置。',
      serverMode: '尋香識命'
    },
    {
      id: 'pre-witch-hunter-idiot',
      name: '預女獵白 · 標準 12 人場',
      description: '最經典的競技板子，博弈平衡性極佳。',
      serverMode: '預女獵白'
    },
    {
      id: 'wolf-king-dreamcatcher',
      name: '狼王 & 攝夢人 · 12 人場',
      description: '狼王帶隊，攝夢人守護夢境。',
      serverMode: '狼王攝夢人'
    },
    {
      id: 'mech-wolf-psychic',
      name: '機械狼 vs 通女獵守 · 12 人場',
      description: '機械狼學習技能，通靈師洞察真偽。',
      serverMode: '機械狼通女獵守'
    },
    {
      id: 'pre-witch-hunter',
      name: '預女獵 · 標準 9 人場',
      description: '快節奏經典局，適合新老玩家快速上手。',
      serverMode: '預女獵'
    }
  ];

  return (
    <div className="card card-wide dashboard">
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
        
        {/* 🚪 Join Room Section (Now on Top) */}
        <div className="card" style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '25px', width: '100%', maxWidth: 'none', display: 'flex', flexDirection: 'column', textAlign: 'center' }}>
          <h3 style={{ marginBottom: '15px' }}>加入现有房间 (E.g. 9999)</h3>
          <div style={{ display: 'flex', gap: '10px', maxWidth: '400px', margin: '0 auto', width: '100%', flexWrap: 'wrap' }}>
            <input 
              type="text" 
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              placeholder="0000" 
              value={searchId}
              onChange={(e) => setSearchId(e.target.value.replace(/\D/g, '').slice(0, 4))}
              style={{ textAlign: 'center', fontSize: '1.2rem', letterSpacing: '2px', flex: 1, minWidth: '150px' }}
            />
            <button 
              className="btn btn-secondary btn-fit" 
              style={{ margin: 0, opacity: searchId.length === 4 ? 1 : 0.5 }} 
              disabled={searchId.length !== 4}
              onClick={() => { if (searchId.length === 4) onJoinRoom(searchId); }}
            >
              立即加入
            </button>
          </div>
        </div>

        {/* 🛠️ Custom Mode Section */}
        <div className="card" style={{ background: 'rgba(255, 191, 0, 0.05)', borderColor: 'rgba(255, 191, 0, 0.3)', padding: '25px', width: '100%', maxWidth: 'none', display: 'flex', flexDirection: 'column', textAlign: 'center' }}>
          <h3 style={{ color: 'var(--amber-glow)', marginBottom: '15px' }}>自定義模式</h3>
          <button className="btn btn-primary btn-fit" style={{ margin: '0 auto' }} onClick={() => setShowCustomModal(true)}>開啟自定義配置</button>
        </div>

        {/* 🃏 Game Modes Section (Now Below) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {GAME_MODES.map(mode => (
            <div key={mode.id} className="card" style={{ background: 'rgba(255, 191, 0, 0.05)', padding: '25px', width: '100%', maxWidth: 'none', textAlign: 'left', border: '1px solid rgba(255, 191, 0, 0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px' }}>
                <div style={{ flex: 1, minWidth: '250px' }}>
                  <h3 style={{ marginBottom: '8px', fontSize: '1.2rem' }}>模式：{mode.name}</h3>
                  <p style={{ fontSize: '0.9rem', color: 'var(--text-dim)' }}>{mode.description}</p>
                </div>
                <button className="btn btn-primary btn-fit" style={{ margin: 0 }} onClick={() => onCreateRoom(mode.serverMode)}>创建房间</button>
              </div>
            </div>
          ))}
          
          <div className="card" style={{ background: 'rgba(255, 255, 255, 0.01)', border: '1px dashed rgba(255,255,255,0.1)', padding: '15px', textAlign: 'center', opacity: 0.6 }}>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>更多模式（如 9 人速爽场）敬请期待...</p>
          </div>
        </div>

      </div>
      {showCustomModal && (
        <CustomModeModal 
          onClose={() => setShowCustomModal(false)}
          onCreateRoom={(mode, config) => {
            setShowCustomModal(false);
            onCreateRoom(mode, config);
          }}
        />
      )}
    </div>
  );
}

export default Lobby;
