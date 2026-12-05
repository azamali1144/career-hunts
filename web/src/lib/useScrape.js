import { useEffect, useRef, useState } from 'react';

/** Live scrape state from the SSE stream. Calls onDone when a run finishes. */
export function useScrape(onDone) {
  const [state, setState] = useState(null);
  const [events, setEvents] = useState([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let es;
    let retry;
    let wait = 1000;
    const connect = () => {
      es = new EventSource('/api/scrape/stream');
      es.onopen = () => { wait = 1000; };
      es.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.state) setState(e.state);
        if (e.type === 'start') setEvents([]);
        if (e.type === 'company' || e.type === 'start' || e.type === 'done') setEvents((xs) => [e, ...xs].slice(0, 300));
        if (e.type === 'done') doneRef.current?.(e);
      };
      es.onerror = () => {
        es.close();
        // The API may be (re)starting: retry quickly at first, then back off up to 15 s.
        retry = setTimeout(connect, wait);
        wait = Math.min(wait * 2, 15000);
      };
    };
    connect();
    return () => { es?.close(); clearTimeout(retry); };
  }, []);

  return { state, events };
}
