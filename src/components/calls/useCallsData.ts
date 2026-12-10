/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Abonnement aux appels à candidatures et aux candidatures. Le serveur
// filtre déjà : un adhérent ne reçoit que les appels publiés et ses propres
// candidatures ; un gestionnaire reçoit tout. `refresh()` relance
// immédiatement la lecture après une action (sinon polling de 8 s).

import { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query, db } from '../../lib/firebase';

export function useCallsData(enabled: boolean) {
  const [calls, setCalls] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setCalls([]);
      setApplications([]);
      return;
    }
    const unsubCalls = onSnapshot(
      query(collection(db, 'calls'), orderBy('createdAt', 'desc')),
      (snap) => setCalls(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.warn('Calls subscription error:', err)
    );
    const unsubApps = onSnapshot(
      query(collection(db, 'call_applications'), orderBy('createdAt', 'desc')),
      (snap) => setApplications(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.warn('Call applications subscription error:', err)
    );
    return () => {
      unsubCalls();
      unsubApps();
    };
  }, [enabled, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  return { calls, applications, refresh };
}
