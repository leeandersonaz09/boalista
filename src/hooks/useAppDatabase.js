import { useEffect, useRef, useState } from 'react';
import { databaseService } from '../services/databaseService';

/**
 * Inscreve a tela no banco offline.
 * Opcionalmente recebe uma lista de chaves (`['inventory', 'settings']`) para
 * só re-renderizar quando alguma dessas fatias realmente mudar de referência,
 * evitando que todas as abas montadas re-renderizem a cada edição no estoque.
 */
export function useAppDatabase(watchedKeys = null) {
  const [state, setState] = useState(() => databaseService.getState());
  const [ready, setReady] = useState(false);
  const keysRef = useRef(watchedKeys);
  keysRef.current = watchedKeys;
  const lastStateRef = useRef(state);

  useEffect(() => {
    let active = true;
    databaseService.init().then((initial) => {
      if (active) {
        lastStateRef.current = initial;
        setState(initial);
        setReady(true);
      }
    });
    const unsub = databaseService.subscribe((next) => {
      if (!active) return;
      const keys = keysRef.current;
      if (Array.isArray(keys) && keys.length > 0) {
        const prev = lastStateRef.current;
        let changed = false;
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (prev?.[k] !== next?.[k]) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
      }
      lastStateRef.current = next;
      setState(next);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  return { state, ready };
}
