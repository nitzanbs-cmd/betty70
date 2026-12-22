// חיבור בין טלפונים, בלי שרת ובלי הרשמה: הודעות קטנות דרך שני שרתי MQTT ציבוריים.
// שניהם פעילים במקביל, כך שאם אחד נופל המשחק ממשיך.
// עוברים בהם רק השמות שהוקלדו ומצב הלוח. התמונות לא עוברות שם.
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

function openRoom(code, me, on) {
  const base = 'betty70-wonderland-k7x2-v2/' + code + '/';
  const mine = base + 'p/' + me.id;
  const links = [];
  let last = null, closed = false;
  const hello = () => JSON.stringify({ name: me.name, at: me.at });

  BROKERS.forEach((url, b) => {
    const c = mqtt.connect(url, {
      clientId: 'b70' + Math.random().toString(36).slice(2, 14),
      keepalive: 20, reconnectPeriod: 2500, connectTimeout: 8000, clean: true,
      will: { topic: mine, payload: '', retain: true, qos: 1 },
    });
    links.push(c);
    c.on('connect', () => {
      c.subscribe(base + '#', { qos: 1 });
      c.publish(mine, hello(), { retain: true, qos: 1 });
      // מי שמחזיק מצב חדש יותר מרפא שרת שאיבד אותו
      setTimeout(() => { if (last && !closed) c.publish(base + 'state', last, { retain: true, qos: 1 }); }, 1500);
      on.status(links.some(x => x.connected));
    });
    c.on('close', () => { on.dropped(b); if (!closed) on.status(links.some(x => x.connected)); });
    c.on('error', () => {});
    c.on('message', (topic, buf) => {
      if (closed || buf.length > 20000) return;
      const t = topic.slice(base.length), s = buf.toString();
      if (t.startsWith('p/')) {
        const id = t.slice(2);
        let v = null;
        try { v = s ? JSON.parse(s) : null; } catch { return; }
        // ניתוק ישן שלי (רענון דף) לא אמור למחוק אותי
        if (id === me.id && !v) { c.publish(mine, hello(), { retain: true, qos: 1 }); return; }
        on.person(b, id, v && { name: String(v.name || '').slice(0, 16) || 'אורח', at: +v.at || 0 });
      } else if (t === 'state' && s) {
        try { on.state(JSON.parse(s)); } catch {}
      }
    });
  });

  return {
    send(state) {
      last = JSON.stringify(state);
      links.forEach(c => c.publish(base + 'state', last, { retain: true, qos: 1 }));
    },
    keep(state) { last = JSON.stringify(state); },
    close() {
      closed = true;
      links.forEach(c => { if (c.connected) c.publish(mine, '', { retain: true, qos: 1 }, () => c.end()); else c.end(true); });
    },
  };
}
