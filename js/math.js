// flame-lily WebGL2 port — math, seeded PRNG, spin, sparks path, and camera
window.FlameLily = window.FlameLily || {};

(function (FL) {
  const PI = Math.PI;
  const TAU = 2 * Math.PI;

  // ---- Timeline & scene constants (matching flame_lily.py) ----
  const W = 1080;
  const H = 1920;
  const FPS = 60;
  const T_HIT = 0.32;
  const BPM = 81.0;
  const beatAt = (n) => T_HIT + (n * 60.0) / BPM;

  const T_RISE = 3.45;
  const T_DIVE = 3.95;
  const T_BURN = beatAt(12);
  const T_OUT = 12.55;
  const T_END = Math.round(((20 * 60) / BPM) * 60) / 60; // ~14.8167s

  const Y_LOW = -2.0;
  const Y_TOP = 1.95;
  const OMEGA = TAU * 1.12;
  const PHI0 = 0.4;
  const SPIN = 0.44;
  const HERO_EL = (33 * PI) / 180;
  const T_FACE = 8.9;
  const DOME_C = [0.0, 0.10, 0.0];
  const BEATS = [beatAt(10), beatAt(11)];
  const T_LIGHT = T_DIVE - 0.10;
  const HERO_DIR = [0.0, Math.sin(HERO_EL), Math.cos(HERO_EL)];
  const SHIFT = 0.07;

  const LIVE = 1.0;
  const CELL = 4;
  const POSE = 15;
  const STUDIO = 0.30;
  const STUDIO_LIT = 0.16;

  const N_FLY = 900000;
  const N_ASH = 700000;
  const N_TRAIL = 289000;
  const N_BURST = 45000;

  // ---- Deterministic Seeded PRNG (sfc32 + Box-Muller Gaussian) ----
  class RNG {
    constructor(seed) {
      let s = (seed >>> 0) + 0x9e3779b9;
      const splitmix = () => {
        s = (s + 0x9e3779b9) >>> 0;
        let z = s;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
        return (z ^ (z >>> 16)) >>> 0;
      };
      this.a = splitmix();
      this.b = splitmix();
      this.c = splitmix();
      this.d = splitmix();
      this._spare = null;
      // warm up
      for (let i = 0; i < 12; i++) this.random();
    }

    random() {
      const t = (this.a + this.b) >>> 0;
      this.a = this.b ^ (this.b >>> 9);
      this.b = (this.c + (this.c << 3)) >>> 0;
      this.c = ((this.c << 21) | (this.c >>> 11)) >>> 0;
      this.d = (this.d + 1) >>> 0;
      const r = (t + this.d) >>> 0;
      this.c = (this.c + r) >>> 0;
      return r / 4294967296;
    }

    uniform(lo = 0, hi = 1) {
      return lo + (hi - lo) * this.random();
    }

    normal(mean = 0, std = 1) {
      if (this._spare !== null) {
        const v = this._spare;
        this._spare = null;
        return mean + std * v;
      }
      let u1 = 0;
      while (u1 <= 1e-12) u1 = this.random();
      const u2 = this.random();
      const r = Math.sqrt(-2.0 * Math.log(u1));
      const th = TAU * u2;
      this._spare = r * Math.sin(th);
      return mean + std * r * Math.cos(th);
    }

    normal3(mean = 0, std = 1) {
      const m = Array.isArray(mean) ? mean : [mean, mean, mean];
      const s = Array.isArray(std) ? std : [std, std, std];
      return [
        this.normal(m[0], s[0]),
        this.normal(m[1], s[1]),
        this.normal(m[2], s[2]),
      ];
    }

    int(lo, hi) {
      return lo + Math.floor(this.random() * (hi - lo));
    }

    choiceSign() {
      return this.random() < 0.5 ? -1 : 1;
    }
  }

  // ---- Math helpers ----
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const sm = (x) => {
    const c = clamp(x, 0, 1);
    return c * c * (3 - 2 * c);
  };
  const rad = (deg) => (deg * PI) / 180;

  const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vScale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const vMul = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
  const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vCross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const vNorm = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]) + 1e-12;
    return [v[0] / n, v[1] / n, v[2] / n];
  };
  const rotY = (p, th) => {
    const c = Math.cos(th);
    const s = Math.sin(th);
    return [c * p[0] - s * p[2], p[1], s * p[0] + c * p[2]];
  };
  const lin = (r, g, b) => [
    Math.pow(clamp(r, 0, 255) / 255.0, 2.2),
    Math.pow(clamp(g, 0, 255) / 255.0, 2.2),
    Math.pow(clamp(b, 0, 255) / 255.0, 2.2),
  ];

  // Row-major 4x4 matrix operations (matching numpy M @ v)
  function mat4Mul(A, B) {
    const out = new Float32Array(16);
    for (let r = 0; r < 4; r++) {
      const r4 = r * 4;
      const a0 = A[r4], a1 = A[r4 + 1], a2 = A[r4 + 2], a3 = A[r4 + 3];
      for (let c = 0; c < 4; c++) {
        out[r4 + c] = a0 * B[c] + a1 * B[4 + c] + a2 * B[8 + c] + a3 * B[12 + c];
      }
    }
    return out;
  }

  function mat4MulVec4(M, x, y, z, w) {
    return [
      M[0] * x + M[1] * y + M[2] * z + M[3] * w,
      M[4] * x + M[5] * y + M[6] * z + M[7] * w,
      M[8] * x + M[9] * y + M[10] * z + M[11] * w,
      M[12] * x + M[13] * y + M[14] * z + M[15] * w,
    ];
  }

  function lookAt(eye, tgt, up = [0, 1, 0]) {
    const f = unit(vSub(tgt, eye));
    const s = unit(vCross(f, up));
    const u = vCross(s, f);
    const M = new Float32Array(16);
    M[0] = s[0]; M[1] = s[1]; M[2] = s[2]; M[3] = -vDot(s, eye);
    M[4] = u[0]; M[5] = u[1]; M[6] = u[2]; M[7] = -vDot(u, eye);
    M[8] = -f[0]; M[9] = -f[1]; M[10] = -f[2]; M[11] = vDot(f, eye);
    M[15] = 1;
    return M;
  }

  function perspective(fov, asp, n, f) {
    const k = 1 / Math.tan(rad(fov) / 2);
    const M = new Float32Array(16);
    M[0] = k / asp;
    M[5] = k;
    M[6] = -SHIFT;
    M[10] = (f + n) / (n - f);
    M[11] = (2 * f * n) / (n - f);
    M[14] = -1;
    return M;
  }

  function ortho(r, n, f) {
    const M = new Float32Array(16);
    M[0] = 1 / r;
    M[5] = 1 / r;
    M[10] = -2 / (f - n);
    M[11] = -(f + n) / (f - n);
    M[15] = 1;
    return M;
  }

  // Linear interpolation over sorted arrays
  function interp1(x, xs, ys) {
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const f = (x - xs[lo]) / (xs[hi] - xs[lo]);
    return ys[lo] * (1 - f) + ys[hi] * f;
  }

  // ---- Spin ----
  class Spin {
    constructor() {
      const N = 2801;
      this.t = new Float64Array(N);
      this.th = new Float64Array(N);
      const w = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const ti = (T_END * i) / (N - 1);
        this.t[i] = ti;
        w[i] = SPIN * (1 - 0.60 * sm((ti - 5.4) / 2.4) * (1 - sm((ti - 9.9) / 1.6)));
      }
      this.th[0] = 0;
      for (let i = 1; i < N; i++) {
        this.th[i] = this.th[i - 1] + 0.5 * (w[i] + w[i - 1]) * (this.t[i] - this.t[i - 1]);
      }
      const thFace = interp1(T_FACE, this.t, this.th);
      for (let i = 0; i < N; i++) this.th[i] -= thFace;
    }

    at(t) {
      return interp1(t, this.t, this.th);
    }
  }

  // ---- Hermite & Catmull helpers ----
  function hermiteVec(x, p0, m0, p1, m1) {
    const x2 = x * x;
    const x3 = x2 * x;
    const h00 = 2 * x3 - 3 * x2 + 1;
    const h10 = x3 - 2 * x2 + x;
    const h01 = -2 * x3 + 3 * x2;
    const h11 = x3 - x2;
    const out = new Array(p0.length);
    for (let i = 0; i < p0.length; i++) {
      out[i] = h00 * p0[i] + h10 * m0[i] + h01 * p1[i] + h11 * m1[i];
    }
    return out;
  }

  // ---- Sparks path (240 Hz table) ----
  class Sparks {
    constructor(hero, spin) {
      this.HZ = 240;
      const n = Math.floor(T_END * this.HZ);
      this.n = n;
      this.tab = new Float32Array(2 * n * 4);
      const hit = [0.0, -1.42, 0.42];
      const ryX = [-2.0, -1.4, 0.4, 1.0, 1.95];
      const ryY = [0.62, 0.50, 1.72, 1.80, 0.85];

      for (let k = 0; k < 2; k++) {
        const sgn = k === 0 ? 1 : -1;
        const S = [0.36 * sgn, -1.42 + 0.24 * sgn, 0.42];
        const V = [-0.45 * sgn, -1.5 * sgn, 0.0];
        const hitM1 = [-2.6 * sgn * T_HIT, 0.5 * sgn * T_HIT, 0.0];
        const startM0 = [V[0] * T_HIT, V[1] * T_HIT, V[2] * T_HIT];

        // Catmull control points for t >= T_OUT
        const ts = [
          T_OUT,
          T_OUT + 0.394 * (T_END - T_OUT),
          T_OUT + 0.770 * (T_END - T_OUT),
          T_END,
        ];
        const ps = [
          [0.0, -1.30, 0.1],
          [-0.62 * sgn, -1.52 - 0.34 * sgn, 0.10],
          [0.45 * sgn, -1.42 + 0.70 * sgn, 0.36],
          S,
        ];
        const vs = [
          [-0.8 * sgn, 0.2, 0.0],
          vScale(vSub(ps[2], ps[0]), 1 / (ts[2] - ts[0])),
          vScale(vSub(ps[3], ps[1]), 1 / (ts[3] - ts[1])),
          V,
        ];

        for (let i = 0; i < n; i++) {
          const t = i / this.HZ;
          let p;
          if (t < T_HIT) {
            p = hermiteVec(t / T_HIT, S, startM0, hit, hitM1);
          } else if (t < T_DIVE) {
            const x = (t - T_HIT) / (T_RISE - T_HIT);
            let y = Y_LOW + (Y_TOP - Y_LOW) * x;
            if (x < 0.12) y = hit[1] + (y - hit[1]) * sm(x / 0.12);
            if (x > 1) y = Y_TOP;
            const ph = PHI0 + OMEGA * (t - T_HIT) + k * PI;
            const s10 = sm(x / 0.10);
            const r = interp1(y, ryX, ryY) * s10;
            const q = [
              r * Math.cos(ph) + hit[0] * (1 - s10),
              y,
              r * Math.sin(ph) + hit[2] * (1 - s10),
            ];
            const hw = rotY(hero, spin.at(t));
            const e = Math.pow(sm((t - (T_RISE - 0.15)) / (T_DIVE - T_RISE + 0.15)), 1.3);
            p = [
              q[0] * (1 - e) + hw[0] * e,
              q[1] * (1 - e) + hw[1] * e,
              q[2] * (1 - e) + hw[2] * e,
            ];
          } else if (t < T_OUT) {
            p = rotY(hero, spin.at(t));
          } else {
            let seg = 0;
            if (t >= ts[2]) seg = 2;
            else if (t >= ts[1]) seg = 1;
            const d = ts[seg + 1] - ts[seg];
            p = hermiteVec(
              (t - ts[seg]) / d,
              ps[seg],
              vScale(vs[seg], d),
              ps[seg + 1],
              vScale(vs[seg + 1], d)
            );
          }

          let inten = t < T_DIVE ? 1.0 : 0.0;
          inten *= 1 - sm((t - (T_DIVE - 0.06)) / 0.06);
          if (t >= T_OUT) {
            inten = Math.max(inten, sm((t - T_OUT) / 0.45));
          }
          const idx = (k * n + i) * 4;
          this.tab[idx] = p[0];
          this.tab[idx + 1] = p[1];
          this.tab[idx + 2] = p[2];
          this.tab[idx + 3] = inten;
        }
      }
    }

    at(k, t) {
      const tm = ((t % T_END) + T_END) % T_END;
      const x = tm * this.HZ;
      const i = Math.floor(x) % this.n;
      const i1 = (i + 1) % this.n;
      const f = x - Math.floor(x);
      const a = (k * this.n + i) * 4;
      const b = (k * this.n + i1) * 4;
      return [
        this.tab[a] * (1 - f) + this.tab[b] * f,
        this.tab[a + 1] * (1 - f) + this.tab[b + 1] * f,
        this.tab[a + 2] * (1 - f) + this.tab[b + 2] * f,
        this.tab[a + 3] * (1 - f) + this.tab[b + 3] * f,
      ];
    }
  }

  // ---- Camera (monotone Hermite) ----
  class Camera {
    constructor(hero, spin) {
      this.hero = hero;
      this.spin = spin;
      const KEYS = [
        [0.00, -1.42, 4.3, 4, 0, 0.0],
        [0.50, -1.30, 4.7, 5, 1, 0.0],
        [1.40, -0.80, 9.8, 19, 8, 0.0],
        [3.40, -0.30, 12.6, 15, 30, 0.0],
        [4.10, -0.28, 12.0, 15, 38, 0.0],
        [7.60, 0.05, 4.4, 20, 32, 0.97],
        [9.00, 0.05, 3.6, 22, 28, 1.0],
        [9.80, 0.05, 4.1, 21, 21, 0.95],
        [11.2, 0.22, 12.4, 13, 2, 0.0],
        [12.4, -0.35, 11.0, 9, -2, 0.0],
        [T_END, -1.42, 4.3, 4, 0, 0.0],
      ];
      const n = KEYS.length;
      this.ts = KEYS.map((k) => k[0]);
      this.v = KEYS.map((k) => [k[1], Math.log(k[2]), k[3], k[4], k[5]]);
      const d = [];
      for (let i = 0; i < n - 1; i++) {
        const dt = this.ts[i + 1] - this.ts[i];
        d.push(this.v[i].map((_, j) => (this.v[i + 1][j] - this.v[i][j]) / dt));
      }
      this.m = Array.from({ length: n }, () => [0, 0, 0, 0, 0]);
      for (let i = 1; i < n - 1; i++) {
        for (let j = 0; j < 5; j++) {
          const a = d[i - 1][j];
          const b = d[i][j];
          this.m[i][j] = a * b > 0 ? (2 * a * b) / (a + b) : 0;
        }
      }
      for (let j = 0; j < 5; j++) {
        this.m[0][j] = this.m[n - 1][j] = 0.5 * d[0][j];
      }
    }

    at(t) {
      let i = 0;
      while (i < this.ts.length - 2 && t >= this.ts[i + 1]) i++;
      const dt = this.ts[i + 1] - this.ts[i];
      const x = (t - this.ts[i]) / dt;
      const [y, ld, elDeg, azDeg, w] = hermiteVec(
        x,
        this.v[i],
        this.m[i].map((c) => c * dt),
        this.v[i + 1],
        this.m[i + 1].map((c) => c * dt)
      );
      const hw = rotY(this.hero, this.spin.at(t));
      const tgt = [
        hw[0] * w,
        y * (1 - w) + hw[1] * w,
        hw[2] * w,
      ];
      const el = rad(elDeg);
      const az = rad(azDeg);
      const dist = Math.exp(ld);
      const eye = [
        tgt[0] + dist * Math.sin(az) * Math.cos(el),
        tgt[1] + dist * Math.sin(el),
        tgt[2] + dist * Math.cos(az) * Math.cos(el),
      ];
      return { eye, tgt };
    }
  }

  Object.assign(FL, {
    PI, TAU, W, H, FPS,
    T_HIT, BPM, beatAt, T_RISE, T_DIVE, T_BURN, T_OUT, T_END,
    Y_LOW, Y_TOP, OMEGA, PHI0, SPIN, HERO_EL, T_FACE, DOME_C,
    BEATS, T_LIGHT, HERO_DIR, SHIFT,
    LIVE, CELL, POSE, STUDIO, STUDIO_LIT,
    N_FLY, N_ASH, N_TRAIL, N_BURST,
    RNG, clamp, sm, rad,
    vAdd, vSub, vScale, vMul, vDot, vCross, vNorm, unit, rotY, lin,
    mat4Mul, mat4MulVec4, lookAt, perspective, ortho, interp1,
    Spin, Sparks, Camera,
  });
})(window.FlameLily);
