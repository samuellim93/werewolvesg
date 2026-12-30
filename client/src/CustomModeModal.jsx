import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';

const BAD_ROLES = [
  '狼人', '狼王', '機械狼', '夢魘', '石像鬼',
  '狼美人', '白狼王', '隱狼', '血月使徒', '惡靈騎士',
  '覺醒狼王', '覺醒隱狼', '尋香魅影', '混沌之魔'
];
const GOOD_ROLES = [
  '預言家', '女巫', '獵人', '守衛', '白痴', '攝夢人', '通靈師', '魔術師', '獵魔人', '守墓人', '騎士',
  '覺醒預言家', '灵鹿', '审判官'
];

const getNightActingRoles = (badRoles, goodRoles) => {
  const active = new Set();
  badRoles.forEach(role => {
    if (['狼人', '狼王', '狼美人', '白狼王', '血月使徒', '惡靈騎士', '覺醒狼王', '混沌之魔'].includes(role)) {
      active.add('狼人');
    }
    if (['機械狼', '夢魘', '石像鬼', '覺醒狼王', '覺醒隱狼', '尋香魅影', '混沌之魔'].includes(role)) {
      active.add(role);
    }
  });
  goodRoles.forEach(role => {
    if (['預言家', '女巫', '獵人', '守衛', '攝夢人', '通靈師', '魔術師', '獵魔人', '守墓人', '覺醒預言家', '灵鹿', '审判官'].includes(role)) {
      active.add(role);
    }
  });
  return Array.from(active);
};

function CustomModeModal({ onClose, onCreateRoom, initialPax = 12 }) {
  const [pax, setPax] = useState(initialPax);
  const [selectedBad, setSelectedBad] = useState(['狼人']);
  const [wolfCount, setWolfCount] = useState(3);
  const [selectedGood, setSelectedGood] = useState([]);
  const [civilians, setCivilians] = useState(4);
  const [sequence, setSequence] = useState(['狼人']);
  const [sheriffEnabled, setSheriffEnabled] = useState(false);
  const [openSections, setOpenSections] = useState({
    pax: true,
    bad: false,
    good: false,
    sequence: false,
    sheriff: false
  });

  const toggleSection = (key) => {
    setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const badCount = selectedBad.includes('狼人') ? (selectedBad.length - 1 + wolfCount) : selectedBad.length;
  const goodCount = selectedGood.length;
  const totalSpecial = badCount + goodCount;
  const isOverLimit = totalSpecial > pax;
  const totalCount = totalSpecial + civilians;

  // Auto-calculate civilians to match pax
  useEffect(() => {
    const badCount = selectedBad.includes('狼人') ? (selectedBad.length - 1 + wolfCount) : selectedBad.length;
    const totalSpecial = badCount + selectedGood.length;
    const requiredCivs = Math.max(0, pax - totalSpecial);
    setCivilians(requiredCivs);
  }, [pax, selectedBad, selectedGood, wolfCount]);

  // Sync sequence with selected roles (night-acting only)
  useEffect(() => {
    const nightRoles = getNightActingRoles(selectedBad, selectedGood);
    setSequence(prev => {
      const filtered = prev.filter(role => nightRoles.includes(role));
      const newRoles = nightRoles.filter(role => !prev.includes(role));
      return [...filtered, ...newRoles];
    });
  }, [selectedBad, selectedGood]);

  const toggleRole = (role, type) => {
    if (type === 'bad') {
      setSelectedBad(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]);
    } else {
      setSelectedGood(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]);
    }
  };

  const moveRole = (index, direction) => {
    const newSeq = [...sequence];
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= newSeq.length) return;
    [newSeq[index], newSeq[targetIndex]] = [newSeq[targetIndex], newSeq[index]];
    setSequence(newSeq);
  };

  const handleCreate = () => {
    let rolePool = [];
    
    // Add Bad Roles
    selectedBad.forEach(role => {
      if (role === '狼人') {
        for (let i = 0; i < wolfCount; i++) rolePool.push('狼人');
      } else {
        rolePool.push(role);
      }
    });

    // Add Good Roles
    selectedGood.forEach(role => rolePool.push(role));

    // Add Civilians
    for (let i = 0; i < civilians; i++) rolePool.push('平民');
    
    if (rolePool.length !== pax) {
      alert(`角色總數 (${rolePool.length}) 與人數 (${pax}) 不符！`);
      return;
    }

    if (selectedBad.length === 0) {
        alert('請至少選擇一個狼人陣營角色');
        return;
    }

    onCreateRoom('CUSTOM', {
      maxPlayers: pax,
      rolePool: rolePool,
      sequenceOrder: sequence,
      sheriffEnabled: sheriffEnabled
    });
  };

  return createPortal(
    <div className="modal-overlay custom-modal-overlay" onClick={onClose}>
      <div className="modal-container custom-modal-container" onClick={e => e.stopPropagation()}>
        {/* Sticky Header + Always-Visible Composition Summary Bar */}
        <div className="custom-modal-header">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '1.35rem' }}>自定義模式設置</h2>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: '1.6rem', lineHeight: 1, cursor: 'pointer' }}>&times;</button>
          </div>
          <div className={`custom-summary-bar ${isOverLimit ? 'over-limit' : ''}`}>
            <span>狼 <strong>{badCount}</strong></span>
            <span className="custom-summary-sep">|</span>
            <span>神 <strong>{goodCount}</strong></span>
            <span className="custom-summary-sep">|</span>
            <span>民 <strong>{civilians}</strong></span>
            <span className="custom-summary-sep">|</span>
            <span>共 <strong>{totalCount}/{pax}</strong> 人</span>
          </div>
        </div>

        {/* Scrollable Middle Body with Collapsible Sections */}
        <div className="custom-modal-body">
          {/* Section 1: Pax */}
          <div className="accordion-section">
            <button type="button" className="accordion-header" onClick={() => toggleSection('pax')}>
              <span className="accordion-title">遊戲人數 (Pax)</span>
              <span className="accordion-meta">
                <span className="accordion-badge">{pax} 人</span>
                <span className={`accordion-chevron ${openSections.pax ? 'open' : ''}`}>▾</span>
              </span>
            </button>
            {openSections.pax && (
              <div className="accordion-content">
                <div className="pax-selector" style={{ marginBottom: 0 }}>
                  {[9, 10, 11, 12].map(num => (
                    <button key={num} type="button" className={`pax-btn ${pax === num ? 'active' : ''}`} onClick={() => setPax(num)}>{num} 人</button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Bad Roles */}
          <div className="accordion-section">
            <button type="button" className="accordion-header" onClick={() => toggleSection('bad')}>
              <span className="accordion-title">狼人陣營 (Bad Roles)</span>
              <span className="accordion-meta">
                <span className="accordion-badge">已選 {badCount} 人</span>
                <span className={`accordion-chevron ${openSections.bad ? 'open' : ''}`}>▾</span>
              </span>
            </button>
            {openSections.bad && (
              <div className="accordion-content">
                <div className="role-grid" style={{ marginBottom: 0 }}>
                  {BAD_ROLES.map(role => (
                    <div key={role} style={{ position: 'relative' }}>
                      <div className={`role-chip ${selectedBad.includes(role) ? 'selected' : ''}`} onClick={() => toggleRole(role, 'bad')}>
                        {role}
                      </div>
                      {role === '狼人' && selectedBad.includes('狼人') && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', justifyContent: 'center' }}>
                          <button type="button" onClick={() => setWolfCount(Math.max(1, wolfCount - 1))} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', borderRadius: '4px', width: '24px', cursor: 'pointer' }}>-</button>
                          <span style={{ fontSize: '0.9rem', color: 'var(--amber-glow)', fontWeight: 'bold' }}>{wolfCount}</span>
                          <button type="button" onClick={() => setWolfCount(wolfCount + 1)} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', borderRadius: '4px', width: '24px', cursor: 'pointer' }}>+</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Good Roles */}
          <div className="accordion-section">
            <button type="button" className="accordion-header" onClick={() => toggleSection('good')}>
              <span className="accordion-title">神職陣營 (Good Roles)</span>
              <span className="accordion-meta">
                <span className="accordion-badge">已選 {goodCount} 人</span>
                <span className={`accordion-chevron ${openSections.good ? 'open' : ''}`}>▾</span>
              </span>
            </button>
            {openSections.good && (
              <div className="accordion-content">
                <div className="role-grid" style={{ marginBottom: 0 }}>
                  {GOOD_ROLES.map(role => (
                    <div key={role} className={`role-chip ${selectedGood.includes(role) ? 'selected' : ''}`} onClick={() => toggleRole(role, 'good')}>
                      {role}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Night Sequence */}
          <div className="accordion-section">
            <button type="button" className="accordion-header" onClick={() => toggleSection('sequence')}>
              <span className="accordion-title">夜晚行動順序 (Sequence)</span>
              <span className="accordion-meta">
                <span className="accordion-badge">{sequence.length} 個階段</span>
                <span className={`accordion-chevron ${openSections.sequence ? 'open' : ''}`}>▾</span>
              </span>
            </button>
            {openSections.sequence && (
              <div className="accordion-content">
                <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginBottom: '12px' }}>調整角色在夜晚被喚醒的順序</p>
                {sequence.length === 0 ? (
                  <p style={{ textAlign: 'center', color: 'var(--text-dim)', padding: '12px' }}>請先選擇角色</p>
                ) : (
                  sequence.map((role, index) => (
                    <div key={role} className="sequence-item">
                      <span>{index + 1}. {role}</span>
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <button type="button" onClick={() => moveRole(index, -1)} style={{ background: 'none', border: 'none', color: 'var(--amber-glow)', cursor: 'pointer' }}>▲</button>
                        <button type="button" onClick={() => moveRole(index, 1)} style={{ background: 'none', border: 'none', color: 'var(--amber-glow)', cursor: 'pointer' }}>▼</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Section 5: Sheriff Mode */}
          <div className="accordion-section">
            <button type="button" className="accordion-header" onClick={() => toggleSection('sheriff')}>
              <span className="accordion-title">警長競選模式 (Sheriff)</span>
              <span className="accordion-meta">
                <span className="accordion-badge">{sheriffEnabled ? 'ON' : 'OFF'}</span>
                <span className={`accordion-chevron ${openSections.sheriff ? 'open' : ''}`}>▾</span>
              </span>
            </button>
            {openSections.sheriff && (
              <div className="accordion-content">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)', textAlign: 'left' }}>開啟後第一天白天將進行警長競選</span>
                  <button
                    type="button"
                    className={`btn ${sheriffEnabled ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      width: 'auto',
                      padding: '6px 18px',
                      margin: 0,
                      fontSize: '0.82rem',
                      borderColor: sheriffEnabled ? 'var(--amber-glow)' : 'var(--text-dim)',
                      background: sheriffEnabled ? 'var(--amber-glow)' : 'transparent',
                      color: sheriffEnabled ? 'black' : 'var(--text-dim)',
                      fontWeight: 'bold',
                      flexShrink: 0
                    }}
                    onClick={() => setSheriffEnabled(!sheriffEnabled)}
                  >
                    {sheriffEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="custom-modal-footer">
          <button type="button" className="btn btn-secondary" style={{ flex: 1, marginTop: 0 }} onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" style={{ flex: 2, marginTop: 0 }} onClick={handleCreate}>生成房間</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default CustomModeModal;
