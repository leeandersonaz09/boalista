import { useEffect, useState } from 'react';
import { databaseService } from '../services/databaseService';

export function useAppDatabase() {
  const [state, setState] = useState(() => databaseService.getState());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    databaseService.init().then((initial) => {
      if (active) {
        setState(initial);
        setReady(true);
      }
    });
    const unsub = databaseService.subscribe((next) => {
      if (active) setState({ ...next });
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  return { state, ready };
}
