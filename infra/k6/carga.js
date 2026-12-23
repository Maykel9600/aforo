// Lo lanza scripts/load.mjs, que prepara los datos y comprueba después la base de datos.
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter } from 'k6/metrics';

const { sessions, spaces, stampede: target } = JSON.parse(open('/datos/datos.json'));
const LIMIT = __ENV.MODO === 'limite';
const BASE = 'http://api:3000/api';
const unexpected = new Counter('respuestas_inesperadas');
const won = { sala: new Counter('avalancha_sala'), taller: new Counter('avalancha_taller') };

const scenarios = {
  consultas: {
    executor: 'constant-arrival-rate',
    exec: 'browse',
    rate: 300,
    duration: '45s',
    preAllocatedVUs: 300,
    maxVUs: 500,
  },
  reservas: {
    executor: 'constant-arrival-rate',
    exec: 'book',
    rate: 40,
    duration: '45s',
    preAllocatedVUs: 100,
    maxVUs: 200,
  },
  // A mitad de la prueba, con lo demás en marcha: 200 personas a la vez.
  avalancha: {
    executor: 'per-vu-iterations',
    exec: 'stampede',
    vus: 200,
    iterations: 1,
    startTime: '20s',
    maxDuration: '20s',
  },
};
// Cinco segundos para entrar en calor y escalones de ocho, cada uno con su propio p95.
const RATES = [500, 750, 1000, 1250, 1500, 1750];
const step = (rate, startTime, duration) => ({
  executor: 'constant-arrival-rate',
  exec: 'browse',
  rate,
  startTime,
  duration,
  gracefulStop: '1s',
  preAllocatedVUs: 200,
  maxVUs: 400,
  tags: { ritmo: duration === '5s' ? 'previo' : String(rate) },
});
const limit = {
  previo: step(300, '0s', '5s'),
  ...Object.fromEntries(
    RATES.map((rate, i) => [`ritmo_${rate}`, step(rate, `${5 + 8 * i}s`, '8s')]),
  ),
};

export const options = LIMIT
  ? {
      scenarios: limit,
      summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
      // Aquí un umbral superado no es un fallo: marca dónde está el techo.
      thresholds: Object.fromEntries(
        RATES.flatMap((rate) => [
          [`http_req_duration{ritmo:${rate}}`, ['p(95)<250']],
          [`dropped_iterations{scenario:ritmo_${rate}}`, ['count==0']],
        ]),
      ),
    }
  : {
      scenarios,
      summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
      thresholds: {
        'http_req_duration{fase:normal,tipo:consulta}': ['p(95)<50'],
        'http_req_duration{fase:normal,tipo:reserva}': ['p(95)<150'],
        'http_req_duration{fase:normal,tipo:cancelacion}': ['p(95)<150'],
        // Los peores momentos van aparte: en un único p95 no se vería ni lo normal ni lo malo.
        'http_req_duration{fase:arranque}': ['p(95)<1500'],
        'http_req_duration{fase:avalancha}': ['p(95)<1500'],
        respuestas_inesperadas: ['count==0'],
        avalancha_sala: ['count==1'],
        avalancha_taller: ['count==20'],
        dropped_iterations: ['count==0'],
      },
    };

/** Recién arrancado, durante la avalancha y poco después, o el resto del tiempo. */
function phase() {
  const second = exec.instance.currentTestRunDuration / 1000;
  if (second < 5) return 'arranque';
  return second >= 20 && second < 25 ? 'avalancha' : 'normal';
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function request(method, path, tipo, expected, { token, body } = {}) {
  const headers = {
    // La API confía en el último salto, que aquí es k6. Cada petición simula otra IP:
    // con una sola, el límite de peticiones pararía la prueba, que es justo su trabajo.
    'X-Forwarded-For': `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join('.')}`,
    Origin: __ENV.ORIGIN,
  };
  if (token) headers.Cookie = `__Host-aforo_session=${token}`;
  if (method === 'POST') headers['Idempotency-Key'] = crypto.randomUUID();
  if (body) headers['Content-Type'] = 'application/json';
  const response = http.request(method, BASE + path, body ? JSON.stringify(body) : null, {
    headers,
    tags: { tipo, fase: phase(), name: `${method} ${tipo}` },
    responseCallback: http.expectedStatuses(...expected),
  });
  if (!expected.includes(response.status)) {
    unexpected.add(1);
    if (__ITER < 3)
      console.error(method, tipo, response.status, String(response.body).slice(0, 200));
  }
  return response;
}

const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function browse() {
  const kind = Math.random();
  if (kind < 0.5) {
    const from = inDays(5 + Math.floor(Math.random() * 60));
    request('GET', `/spaces/${pick(spaces)}/availability?from=${from}&days=7`, 'consulta', [200]);
  } else if (kind < 0.75) request('GET', '/spaces?limit=25', 'consulta', [200]);
  else if (kind < 0.9) request('GET', '/events', 'consulta', [200]);
  else request('GET', '/bookings', 'consulta', [200], { token: pick(sessions) });
}

export function book() {
  let start;
  do {
    start = new Date(`${inDays(8 + Math.floor(Math.random() * 70))}T00:00:00Z`);
  } while (start.getUTCDay() % 6 === 0);
  start.setUTCHours(10 + 2 * Math.floor(Math.random() * 4));
  const token = pick(sessions);
  const response = request('POST', '/bookings', 'reserva', [201, 409], {
    token,
    body: {
      spaceId: pick(spaces),
      attendees: 1,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 3_600_000).toISOString(),
    },
  });
  if (response.status === 201) {
    request('POST', `/bookings/${response.json('id')}/cancel`, 'cancelacion', [200], { token });
  }
}

export function stampede() {
  const token = sessions[exec.vu.idInTest % sessions.length];
  const [sala, taller] = [target.space, target.eventId];
  const a = request('POST', '/bookings', 'avalancha', [201, 409], { token, body: sala });
  if (a.status === 201) won.sala.add(1);
  const b = request('POST', `/events/${taller}/bookings`, 'avalancha', [201, 409], {
    token,
    body: { seats: 1 },
  });
  if (b.status === 201) won.taller.add(1);
}
