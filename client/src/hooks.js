import { useCallback, useEffect, useRef, useState } from 'react';

/** Loads data now and again every `ms`, so pages stay current without refreshing. */
export function usePoll(load, deps = [], ms = 15000) {
  const [state, setState] = useState({ data: null, error: '' });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await load();
      if (turn === latest.current) setState({ data, error: '' });
    } catch (e) {
      if (turn === latest.current) setState((s) => ({ ...s, error: e.message }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setState({ data: null, error: '' });
    reload();
    const timer = setInterval(reload, ms);
    return () => {
      clearInterval(timer);
      latest.current += 1;
    };
  }, [reload, ms]);

  return { ...state, reload };
}

/** Runs a button or form action with a busy flag, an error and a success note. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = async (work, success = '') => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await work();
      setDone(success);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

export const formValues = (form) => Object.fromEntries(new FormData(form));
