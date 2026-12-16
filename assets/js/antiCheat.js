const AntiCheat = (() => {
  let active = false, away = false, onViolation = null;

  function reportLeave() {
    if (!active || away) return;
    away = true;
    if (onViolation) onViolation('tab');
  }
  const onVisibility = () => {
    if (document.hidden) reportLeave();
    else away = false;
  };
  const onBlur = () => reportLeave();
  const onFocus = () => { if (!document.hidden) away = false; };
  const block = e => { if (active) e.preventDefault(); };
  const onKey = e => {
    if (!active) return;
    const k = e.key.toLowerCase();
    if (e.key === 'F12' || (e.ctrlKey && ['t','n','w','c','v','u','s','p'].includes(k)) ||
        (e.ctrlKey && e.shiftKey && ['i','j','c','n'].includes(k)) || e.altKey && e.key === 'Tab') {
      e.preventDefault();
    }
  };
  const onUnload = e => { if (active) { e.preventDefault(); e.returnValue = ''; } };

  return {
    start(cb) {
      onViolation = cb; active = true; away = false;
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);
      document.addEventListener('contextmenu', block);
      document.addEventListener('copy', block);
      document.addEventListener('paste', block);
      document.addEventListener('keydown', onKey);
      window.addEventListener('beforeunload', onUnload);
    },
    stop() {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('contextmenu', block);
      document.removeEventListener('copy', block);
      document.removeEventListener('paste', block);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
    }
  };
})();
