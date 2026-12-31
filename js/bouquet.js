// flame-lily WebGL2 port — procedural Bouquet layout and Sway spring-damper physics
window.FlameLily = window.FlameLily || {};

(function (FL) {
  const {
    PI, TAU, T_HIT, T_RISE, T_DIVE, T_END, Y_LOW, Y_TOP, DOME_C, BEATS, HERO_DIR,
    RNG, clamp, rad, vAdd, vSub, vScale, vMul, vDot, vCross, vNorm, unit, rotY, lin,
  } = FL;

  const TEPAL = 0, TUBE = 1, ANTHER = 2, ROSE = 3, LEAF = 4, RIBBON = 6, KNOT = 7, STEM = 8;
  const M_LILY = 0, M_ROSE = 1, M_LEAF = 2, M_SATIN = 4, M_STAMEN = 5, M_POLLEN = 6, M_STEM = 7, M_BERRY = 8;
  const TIE = [0.0, -1.42, 0.0];

  class Bouquet {
    constructor(rng, spin) {
      this.rng = rng;
      this.spin = spin;
      this.rows = [];
      this.area = [];
      this.hero = null;
      this.heroAxis = null;
      this.heads = [];
      this.todo = [];
      this.faces = [];
      this.gid = 0;
      this.anchor = [[0.0, 9.0, 0.0]]; // group 0 is fixed: tie and stem ends
      // Store petal samples grouped by owner for fast exact bounding-sphere pruning
      this.petalGroups = []; // { own, pts: Float64Array (N*3), cx, cy, cz, r }
      this.balls = []; // { c: [x,y,z], rad }

      this.compose();

      const N = this.rows.length;
      this.count = N;
      this.data = new Float32Array(N * 36);
      this.kind = new Int32Array(N);

      const anchorDist = this.anchor.map((a) => vNorm(vSub(a, TIE)));
      let lilIdx = 0;
      for (let i = 0; i < N; i++) {
        const row = this.rows[i];
        row[32] = i; // row in sway table
        row[34] = anchorDist[row[33] | 0];
        if (row[3] === TEPAL && row[18] > 0) {
          row[35] = lilIdx % 2; // 1: inner petal (in front)
          lilIdx++;
        }
        const off = i * 36;
        for (let j = 0; j < 36; j++) this.data[off + j] = row[j];
        this.kind[i] = row[3] | 0;
      }
    }

    add(kind, o, ax, ay, az, L, Wd, phase, prm, c0, mat, c1, tm, area) {
      this.rows.push([
        o[0], o[1], o[2], kind,
        ax[0], ax[1], ax[2], L,
        ay[0], ay[1], ay[2], Wd,
        az[0], az[1], az[2], phase,
        prm[0], prm[1], prm[2], prm[3],
        c0[0], c0[1], c0[2], mat,
        c1[0], c1[1], c1[2], this.rng.random(),
        tm[0], tm[1], tm[2], tm[3],
        this.rows.length, this.gid, 0, 0,
      ]);
      this.area.push(area);
    }

    static tAt(y) {
      return T_HIT + ((clamp(y, Y_LOW, Y_TOP) - Y_LOW) / (Y_TOP - Y_LOW)) * (T_RISE - T_HIT);
    }

    static spread(n, lo, hi, fixed, seed, kFixed = 1.0) {
      const rng = new RNG(seed);
      const P = [];
      for (let i = 0; i < n; i++) {
        const el = rad(rng.uniform(lo, hi));
        const az = rng.uniform(0, TAU);
        P.push([Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]);
      }
      const yLo = Math.sin(rad(lo));
      const yHi = Math.sin(rad(hi));

      for (let iter = 0; iter < 400; iter++) {
        const F = Array.from({ length: n }, () => [0, 0, 0]);
        const sets = [[P, 1.0], [fixed, kFixed]];
        for (let s = 0; s < 2; s++) {
          const Q = sets[s][0];
          const k = sets[s][1];
          for (let i = 0; i < n; i++) {
            const pi = P[i];
            let fx = 0, fy = 0, fz = 0;
            for (let j = 0; j < Q.length; j++) {
              const qj = Q[j];
              const dx = pi[0] - qj[0];
              const dy = pi[1] - qj[1];
              const dz = pi[2] - qj[2];
              const r2 = dx * dx + dy * dy + dz * dz + 1e-4;
              if (r2 < 2e-4) continue;
              const inv = 1 / (r2 * r2);
              fx += dx * inv;
              fy += dy * inv;
              fz += dz * inv;
            }
            F[i][0] += k * fx;
            F[i][1] += k * fy;
            F[i][2] += k * fz;
          }
        }
        for (let i = 0; i < n; i++) {
          const fi = F[i];
          const fn = Math.hypot(fi[0], fi[1], fi[2]);
          const sc = 0.012 / (1 + fn);
          let x = P[i][0] + fi[0] * sc;
          let y = P[i][1] + fi[1] * sc;
          let z = P[i][2] + fi[2] * sc;
          const pn = Math.hypot(x, y, z) + 1e-12;
          x /= pn; y /= pn; z /= pn;
          const yc = clamp(y, yLo, yHi);
          const h = Math.hypot(x, z) + 1e-9;
          const hs = Math.sqrt(Math.max(0, 1 - yc * yc)) / h;
          P[i][0] = x * hs;
          P[i][1] = yc;
          P[i][2] = z * hs;
        }
      }
      return P;
    }

    compose() {
      const rng = this.rng;
      const tall = unit([0.75, 0, -0.66]);
      const hero = [HERO_DIR];

      const spot = (d, rh, rv) => {
        const lean = d[0] * tall[0] + d[2] * tall[2];
        const vy = rv * (1 + 0.34 * lean + 0.20 * d[1]);
        return [DOME_C[0] + d[0] * rh, DOME_C[1] + d[1] * vy, DOME_C[2] + d[2] * rh];
      };

      this.lily(vAdd(DOME_C, vScale(HERO_DIR, 1.30)), HERO_DIR, 0.84, 1.0, true);
      const dirs = Bouquet.spread(9, 12, 84, hero, 21, 2.0);
      for (const d of dirs) {
        const p = spot(d, rng.uniform(0.92, 1.16), rng.uniform(1.22, 1.50));
        const ax = unit(vAdd([d[0], d[1] * 0.7 + 0.22, d[2]], rng.normal3(0, 0.20)));
        this.lily(p, ax, rng.uniform(0.58, 0.76), rng.uniform(0.62, 1.0), false);
      }
      // Hanging side
      for (const [p, ax, sz, op] of [
        [[-0.98, -0.16, 0.62], [-0.75, -0.05, 0.60], 0.66, 0.95],
        [[-0.92, -0.46, 0.02], [-0.85, -0.35, 0.10], 0.56, 0.78],
      ]) {
        this.lily(p, unit(ax), sz, op, false);
      }
      // Buds on curved stems
      for (const [azDeg, elDeg, rh, rv] of [
        [-50, 66, 1.0, 2.05], [-20, 48, 1.25, 1.85], [-95, 52, 1.1, 1.90], [30, 60, 1.0, 1.75],
        [150, 30, 1.50, 1.5], [205, -10, 1.16, 1.5], [134, -6, 1.40, 1.4], [235, 46, 1.2, 1.7],
      ]) {
        const a = rad(azDeg), e = rad(elDeg);
        const d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
        const o = [DOME_C[0] + d[0] * rh, DOME_C[1] + d[1] * rv, DOME_C[2] + d[2] * rh];
        const ax = unit([d[0], d[1] * 0.2 + (elDeg < 40 ? -0.35 : 0.5), d[2]]);
        this.bud(o, ax);
      }
      const lil = this.heads.map((p) => unit(vSub(p, DOME_C)));
      for (const d of Bouquet.spread(9, -8, 72, lil, 4, 1.5)) {
        const sc = rng.uniform(0.94, 1.08);
        const o = [DOME_C[0] + d[0] * 0.72 * sc, DOME_C[1] + d[1] * 0.86 * sc, DOME_C[2] + d[2] * 0.72 * sc];
        this.rose(o, d);
      }
      // Stems last, once every flower has its place
      const drop = [];
      for (const item of this.todo) {
        const n0 = this.rows.length;
        this.stem(item.top, item.axis, item.rad, item.c0, item.foot, item.own, item.gid);
        if (item.span && this.pierces(this.rows[n0])) {
          this.rows.length = n0;
          this.area.length = n0;
          drop.push(item.span);
        }
      }
      drop.sort((a, b) => b[0] - a[0]);
      for (const [a, b] of drop) {
        this.rows.splice(a, b - a);
        this.area.splice(a, b - a);
      }
      for (const d of Bouquet.spread(9, 5, 80, lil, 8, 0.6)) {
        this.berries(spot(d, 1.02, 1.36), d);
      }
      this.foliage();
      this.tie();
    }

    sprout(o) {
      this.anchor.push([o[0], o[1], o[2]]);
      this.gid = this.anchor.length - 1;
      return this.gid;
    }

    addPetalGroup(own, pts) {
      const n = pts.length / 3;
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < pts.length; i += 3) {
        cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2];
      }
      cx /= n; cy /= n; cz /= n;
      let r2 = 0;
      for (let i = 0; i < pts.length; i += 3) {
        const dx = pts[i] - cx, dy = pts[i + 1] - cy, dz = pts[i + 2] - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) r2 = d2;
      }
      this.petalGroups.push({ own, pts, cx, cy, cz, r: Math.sqrt(r2) });
    }

    // Exact minimum distance from each point in flat Float64Array `pts` (length = 3*M) to nearest other flower
    gap(pts, own = -1, balls = true, earlyBreakSq = 0) {
      const M = pts.length / 3;
      const g = new Float64Array(M);
      const groups = this.petalGroups;
      const nGroups = groups.length;
      const bList = balls ? this.balls : null;
      const nBalls = bList ? bList.length : 0;

      for (let i = 0; i < M; i++) {
        const px = pts[i * 3], py = pts[i * 3 + 1], pz = pts[i * 3 + 2];
        let minD2 = 81.0; // 9.0^2
        let minD = 9.0;

        for (let gi = 0; gi < nGroups; gi++) {
          const grp = groups[gi];
          if (grp.own === own) continue;
          // Bounding sphere test
          const bdx = px - grp.cx, bdy = py - grp.cy, bdz = pz - grp.cz;
          const bd = Math.sqrt(bdx * bdx + bdy * bdy + bdz * bdz) - grp.r;
          if (bd >= minD) continue;

          const P = grp.pts;
          const plen = P.length;
          for (let j = 0; j < plen; j += 3) {
            const dx = px - P[j];
            const dy = py - P[j + 1];
            const dz = pz - P[j + 2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < minD2) {
              minD2 = d2;
              minD = Math.sqrt(d2);
              if (earlyBreakSq > 0 && d2 < earlyBreakSq) break;
            }
          }
          if (earlyBreakSq > 0 && minD2 < earlyBreakSq) break;
        }

        if (bList) {
          for (let bi = 0; bi < nBalls; bi++) {
            const b = bList[bi];
            const dx = px - b.c[0], dy = py - b.c[1], dz = pz - b.c[2];
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - b.rad;
            if (d < minD) minD = d;
          }
        }
        g[i] = minD;
      }
      return g;
    }

    gapMin(pts, own = -1, balls = true) {
      const g = this.gap(pts, own, balls);
      let m = 9.0;
      for (let i = 0; i < g.length; i++) if (g[i] < m) m = g[i];
      return m;
    }

    stem(top, axis, rad0 = 0.017, c0 = [58, 82, 40], foot = true, own = -1, gid = null) {
      const rng = this.rng;
      const h = [top[0], 0, top[2]];
      const a = rng.uniform(0, TAU);
      const q = 0.10 * Math.sqrt(rng.random());
      const p0 = [TIE[0] + q * Math.cos(a), TIE[1], TIE[2] + q * Math.sin(a)];
      const d = vSub(top, p0);
      const dNorm = vNorm(d);
      const nX = 14;
      const pts = new Float64Array(nX * 3);
      const xs = new Float64Array(nX);
      for (let j = 0; j < nX; j++) xs[j] = 0.30 + (0.62 * j) / (nX - 1);

      let best = null;
      for (let k = 0; k < 60; k++) {
        const w = Math.min(1.0, 0.25 + k / 30);
        const n1 = rng.normal3(0, 0.03 + 0.10 * w * (k > 0 ? 1 : 0));
        const c1 = [
          0.10 * h[0] + n1[0],
          0.42 * d[1] + 0.12 + n1[1],
          0.10 * h[2] + n1[2],
        ];
        const n2 = rng.normal3(0, 0.16 * w);
        const k2 = k > 0 ? 1 : 0;
        const c2 = [
          d[0] - axis[0] * 0.34 * dNorm + n2[0] * k2,
          d[1] - axis[1] * 0.34 * dNorm + n2[1] * k2,
          d[2] - axis[2] * 0.34 * dNorm + n2[2] * k2,
        ];
        for (let j = 0; j < nX; j++) {
          const x = xs[j];
          const ix = 1 - x;
          const b1 = 3 * ix * ix * x;
          const b2 = 3 * ix * x * x;
          const b3 = x * x * x;
          pts[j * 3] = p0[0] + b1 * c1[0] + b2 * c2[0] + b3 * d[0];
          pts[j * 3 + 1] = p0[1] + b1 * c1[1] + b2 * c2[1] + b3 * d[1];
          pts[j * 3 + 2] = p0[2] + b1 * c1[2] + b2 * c2[2] + b3 * d[2];
        }
        const g = this.gapMin(pts, own, true);
        if (best === null || g > best.g) best = { g, c1, c2 };
        if (g > 0.05) break;
      }

      if (gid !== null && gid !== undefined) this.gid = gid;
      const cn = rng.normal3(0, 7);
      const col = lin(c0[0] + cn[0], c0[1] + cn[1], c0[2] + cn[2]);
      this.add(STEM, p0, best.c1, best.c2, d, 0, 0, rng.uniform(0, TAU),
        [rad0, rad0 * 0.72, 0, 0], col, M_STEM, lin(112, 60, 36), [0, 0.30, 0, 1], 0.16);

      if (foot) {
        this.gid = 0;
        const rn = rng.normal3(0, 0.05);
        const e = [
          -0.30 * h[0] + rn[0],
          -rng.uniform(0.50, 0.72),
          -0.30 * h[2] + rn[2],
        ];
        const uc1 = unit(best.c1);
        const eNorm = vNorm(e);
        this.add(
          STEM, p0,
          vScale(uc1, -eNorm * 0.34),
          vSub(vScale(e, 0.68), vScale(uc1, 0.05)),
          e, 0, 0, rng.uniform(0, TAU),
          [rad0 * 1.05, rad0 * 1.10, 1, 0], col, M_STEM, lin(112, 84, 46), [0, 0.30, 0, 1], 0.16
        );
      }
      return best.g;
    }

    pierces(row) {
      const nX = 60;
      const pts = new Float64Array(nX * 3);
      for (let j = 0; j < nX; j++) {
        const x = 0.3 + (0.7 * j) / (nX - 1);
        const ix = 1 - x;
        const b1 = 3 * ix * ix * x;
        const b2 = 3 * ix * x * x;
        const b3 = x * x * x;
        pts[j * 3] = row[0] + b1 * row[4] + b2 * row[8] + b3 * row[12];
        pts[j * 3 + 1] = row[1] + b1 * row[5] + b2 * row[9] + b3 * row[13];
        pts[j * 3 + 2] = row[2] + b1 * row[6] + b2 * row[10] + b3 * row[14];
      }
      return this.gapMin(pts, -1, false) < 0.04;
    }

    static petalLocal(P) {
      // 6 petals * 5 u-values * 12 samples = 360 points (flat Float64Array length 1080)
      const us = [-0.92, -0.46, 0.0, 0.46, 0.92];
      const out = new Float64Array(P.length * us.length * 12 * 3);
      let idx = 0;
      for (let pi = 0; pi < P.length; pi++) {
        const [a, p0, p1, L, Wd, lift] = P[pi];
        const ca = Math.cos(a), sa = Math.sin(a);
        const cx = new Float64Array(48);
        const cy = new Float64Array(48);
        const w = new Float64Array(48);
        let sx = 0, sy = 0;
        for (let k = 0; k < 48; k++) {
          const x = (k + 0.5) / 48;
          const an = p0 + (p1 - p0) * Math.pow(x, 1.35);
          sx += (Math.sin(an) * L) / 48;
          sy += (Math.cos(an) * L) / 48;
          cx[k] = sx;
          cy[k] = sy + lift;
          w[k] = Wd * 2.77 * Math.pow(x, 0.66) * Math.pow(1 - x, 0.80);
        }
        for (let ui = 0; ui < us.length; ui++) {
          const u = us[ui];
          for (let k = 3; k < 48; k += 4) {
            out[idx++] = cx[k] * ca - w[k] * u * sa;
            out[idx++] = cy[k];
            out[idx++] = cx[k] * sa + w[k] * u * ca;
          }
        }
      }
      return out;
    }

    frame(d, spin = 0.0) {
      const ay = unit(d);
      const up = Math.abs(ay[1]) < 0.97 ? [0, 1, 0] : [1, 0, 0];
      const ax = unit(vSub(up, vScale(ay, vDot(up, ay))));
      const az = vCross(ax, ay);
      const c = Math.cos(spin), s = Math.sin(spin);
      return [
        [c * ax[0] + s * az[0], c * ax[1] + s * az[1], c * ax[2] + s * az[2]],
        ay,
        [-s * ax[0] + c * az[0], -s * ax[1] + c * az[1], -s * ax[2] + c * az[2]],
      ];
    }

    turn(fx, fz, a) {
      const c = Math.cos(a), s = Math.sin(a);
      return [
        [c * fx[0] + s * fz[0], c * fx[1] + s * fz[1], c * fx[2] + s * fz[2]],
        [-s * fx[0] + c * fz[0], -s * fx[1] + c * fz[1], -s * fx[2] + c * fz[2]],
      ];
    }

    transformLoc(loc, o, fx, fy, fz, dst) {
      const out = dst || new Float64Array(loc.length);
      for (let i = 0; i < loc.length; i += 3) {
        const lx = loc[i], ly = loc[i + 1], lz = loc[i + 2];
        out[i] = o[0] + lx * fx[0] + ly * fy[0] + lz * fz[0];
        out[i + 1] = o[1] + lx * fx[1] + ly * fy[1] + lz * fz[1];
        out[i + 2] = o[2] + lx * fx[2] + ly * fy[2] + lz * fz[2];
      }
      return out;
    }

    settle(loc, o, axis, spin, own) {
      const rnd = new RNG(1000 + own);
      const tmp = new Float64Array(loc.length);
      let best = null;
      for (let k = 0; k < 160; k++) {
        const w = k / 160;
        const no = rnd.normal3(0, 0.03 + 0.17 * w);
        const na = rnd.normal3(0, 0.05 + 0.22 * w);
        const m = k > 0 ? 1 : 0;
        const o2 = [o[0] + no[0] * m, o[1] + no[1] * m, o[2] + no[2] * m];
        const ax = unit([axis[0] + na[0] * m, axis[1] + na[1] * m, axis[2] + na[2] * m]);
        const sp = k === 0 ? spin : rnd.uniform(0, TAU);
        const [fx, fy, fz] = this.frame(ax, sp);
        this.transformLoc(loc, o2, fx, fy, fz, tmp);
        // earlyBreakSq = 0.03^2 = 0.0009 (exact for both < 0.055 and < 0.03)
        const g = this.gap(tmp, own, true, 0.00089);
        let c55 = 0;
        for (let i = 0; i < g.length; i++) if (g[i] < 0.055) c55++;
        const cost = c55 + 9 * vNorm(vSub(o2, o)) + 3 * vNorm(vSub(ax, axis));
        if (best === null || cost < best.cost) {
          best = { cost, o2, ax, sp };
        }
      }
      return [best.o2, best.ax, best.sp];
    }

    lily(o, axis, size, opened, hero = false) {
      const rng = this.rng;
      const own = this.heads.length;
      const P = [];
      const extra = [];
      for (let k = 0; k < 6; k++) {
        const inner = k % 2;
        const j0 = clamp(rng.normal(0, 1), -1.3, 1.3);
        const j1 = clamp(rng.normal(0, 1), -1.3, 1.3);
        const p0 = rad(((inner ? 40 : 62) + 2.5 * j0) * (0.45 + 0.55 * opened));
        const p1 = rad(((inner ? 124 : 150) + 7 * j1) * Math.pow(opened, 1.3));
        const L = size * rng.uniform(0.92, 1.12);
        P.push([
          (k * TAU) / 6 + rng.normal(0, 0.05),
          p0, p1, L,
          L * (inner ? 0.232 : 0.172) * rng.uniform(0.9, 1.1),
          0.034 * inner,
        ]);
        extra.push([
          rng.uniform(0, TAU),
          rng.uniform(1.9, 2.9) * (hero ? 0.5 : 0.85),
          rng.normal(0, 0.22),
        ]);
      }
      const loc = Bouquet.petalLocal(P);
      let spin = hero ? 0.5 : rng.uniform(0, TAU);
      let oUse = [o[0], o[1], o[2]];
      let axUse = [axis[0], axis[1], axis[2]];
      if (!hero) {
        [oUse, axUse, spin] = this.settle(loc, oUse, axUse, spin, own);
      }
      const [fx, fy, fz] = this.frame(axUse, spin);
      const gid = this.sprout(oUse);
      this.heads.push(oUse);
      this.faces.push([oUse, axUse]);
      this.addPetalGroup(own, this.transformLoc(loc, oUse, fx, fy, fz));

      const t0 = Bouquet.tAt(oUse[1] - 0.1);
      const bl0 = hero ? 3.35 : t0 + 0.35 + rng.uniform(0, 0.25);
      if (hero) {
        this.hero = vAdd(oUse, vScale(axUse, 0.10));
        this.heroAxis = axUse;
      }
      const tm = [t0, 0.42, bl0, hero ? 0.95 : 1.0];
      const tone = hero ? 0.45 : (own * 0.618) % 1.0;
      const rgb = [
        118 * (1 - tone) + 184 * tone,
        2 * (1 - tone) + 20 * tone,
        24,
      ];
      const dn = rng.normal3(0, 3);
      const deep = lin(rgb[0] + dn[0], rgb[1] + dn[1], rgb[2] + dn[2]);
      const an = rng.normal3([250, 168, 66], [3, 10, 10]);
      const amber = lin(an[0], an[1], an[2]);

      for (let k = 0; k < 6; k++) {
        const [a, p0, p1, L, Wd, lift] = P[k];
        const [ph, wv, sw] = extra[k];
        const [px, pz] = this.turn(fx, fz, a);
        this.add(TEPAL, vAdd(oUse, vScale(axUse, lift)), px, fy, pz, L, Wd, ph, [p0, p1, wv, sw],
          deep, M_LILY, amber, tm, L * L * 0.42);
      }
      // Stamens
      for (let k = 0; k < 6; k++) {
        const [px, pz] = this.turn(fx, fz, ((k + 0.5) * TAU) / 6 + rng.normal(0, 0.14));
        const L = size * rng.uniform(0.56, 0.68);
        const prm = [rad(rng.normal(9, 4)), rad(rng.normal(60, 8) * (0.45 + 0.55 * opened)), 0.0098, 0.0];
        this.add(TUBE, oUse, px, fy, pz, L, 0, 0, prm, lin(172, 176, 92), M_STAMEN, lin(188, 92, 48), tm, 0.02);
        this.add(ANTHER, oUse, px, fy, pz, L, 0.071 * rng.uniform(0.88, 1.12), rng.normal(0, 0.5), prm,
          lin(112, 46, 12), M_POLLEN, lin(206, 118, 36), tm, 0.02);
      }
      // Pistil
      {
        const [px, pz] = this.turn(fx, fz, rng.uniform(0, TAU));
        const prm = [0.04, rad(38), 0.0115, 0.0];
        this.add(TUBE, oUse, px, fy, pz, size * 0.80, 0, 0, prm, lin(140, 160, 78), M_STAMEN, lin(150, 150, 74), tm, 0.02);
        this.add(ANTHER, oUse, px, fy, pz, size * 0.80, 0.030, 0, [prm[0], prm[1], prm[2], 1.0],
          lin(96, 120, 48), M_STAMEN, lin(140, 158, 74), tm, 0.01);
        this.add(TUBE, oUse, px, fy, pz, size * 0.115, 0, 0, [0.0, 0.10, 0.027, 0.0],
          lin(84, 104, 36), M_STAMEN, lin(132, 140, 58), tm, 0.01);
      }
      this.todo.push({ top: oUse, axis: axUse, rad: 0.017, c0: [58, 82, 40], foot: true, own, gid });
    }

    bud(o, axis) {
      const rng = this.rng;
      const L = rng.uniform(0.30, 0.44);
      const rnd = new RNG(Math.floor(Math.abs(o[0]) * 1e4));
      const pts = new Float64Array(7 * 3);
      let best = null;
      for (let k = 0; k < 240; k++) {
        const n = rnd.normal3(0, 0.02 + (0.30 * k) / 240);
        const m = k > 0 ? 1 : 0;
        const o2 = [o[0] + n[0] * m, o[1] + n[1] * m, o[2] + n[2] * m];
        for (let j = 0; j < 7; j++) {
          const s = (-0.1 + (1.15 * j) / 6) * L;
          pts[j * 3] = o2[0] + axis[0] * s;
          pts[j * 3 + 1] = o2[1] + axis[1] * s;
          pts[j * 3 + 2] = o2[2] + axis[2] * s;
        }
        const g = this.gapMin(pts, -1, true);
        const tip = vAdd(o2, vScale(axis, L * 0.5));
        let veil = 0;
        for (let fi = 0; fi < this.faces.length; fi++) {
          const [c, f] = this.faces[fi];
          const d = vSub(tip, c);
          const h = vDot(d, f);
          if (h > 0) {
            veil += Math.max(0.0, 0.42 - vNorm(vSub(d, vScale(f, h))));
          }
        }
        const cost = 40 * Math.max(0, 0.13 - g) + 2.5 * vNorm(vSub(o2, o)) + 14 * veil;
        if (best === null || cost < best.cost) best = { cost, o2, g };
      }
      const oUse = best.o2;
      const gid = this.sprout(oUse);
      const [fx, fy, fz] = this.frame(axis, rng.uniform(0, TAU));
      const t0 = Bouquet.tAt(oUse[1] - 0.1);
      const ripe = rng.random();
      const l1 = lin(150, 112, 40), l2 = lin(170, 26, 24);
      const c0 = [
        l1[0] * (1 - ripe) + l2[0] * ripe,
        l1[1] * (1 - ripe) + l2[1] * ripe,
        l1[2] * (1 - ripe) + l2[2] * ripe,
      ];
      const startIdx = this.rows.length;
      for (let k = 0; k < 6; k++) {
        const [px, pz] = this.turn(fx, fz, (k * TAU) / 6);
        this.add(TEPAL, oUse, px, fy, pz, L, L * 0.155, 0, [0.40, -0.40, 0.0, 0.10], c0, M_LILY,
          lin(196, 172, 84), [t0, 0.40, t0, 0.5], L * L * 0.22);
      }
      this.todo.push({
        top: oUse, axis, rad: 0.012, c0: [58, 82, 40], foot: true, own: -1, gid,
        span: [startIdx, this.rows.length],
      });
    }

    rose(o, d) {
      const rng = this.rng;
      const axis = unit(vAdd([d[0], d[1] + 0.25, d[2]], rng.normal3(0, 0.12)));
      const R = rng.uniform(0.34, 0.44);
      const rnd = new RNG(Math.floor(Math.abs(o[0]) * 1e4) + 7);
      let best = null;
      const groups = this.petalGroups;

      for (let k = 0; k < 400; k++) {
        const w = k / 400;
        const n = rnd.normal3(0, 0.02 + 0.16 * w);
        const pull = rnd.uniform(0, 0.30) * w;
        const m = k > 0 ? 1 : 0;
        const o2 = [
          o[0] + (n[0] - d[0] * pull) * m,
          o[1] + (n[1] - d[1] * pull) * m,
          o[2] + (n[2] - d[2] * pull) * m,
        ];
        const R2 = R * (1 - rnd.uniform(0, 0.24) * w);
        const c = vAdd(o2, vScale(axis, 0.34 * R2));
        const rad2 = 0.94 * R2;
        const rad2Sq = rad2 * rad2;

        let cut = 0;
        for (let gi = 0; gi < groups.length; gi++) {
          const grp = groups[gi];
          const bdx = c[0] - grp.cx, bdy = c[1] - grp.cy, bdz = c[2] - grp.cz;
          const bLim = grp.r + rad2;
          if (bdx * bdx + bdy * bdy + bdz * bdz >= bLim * bLim) continue;
          const P = grp.pts;
          for (let j = 0; j < P.length; j += 3) {
            const dx = P[j] - c[0], dy = P[j + 1] - c[1], dz = P[j + 2] - c[2];
            if (dx * dx + dy * dy + dz * dz < rad2Sq) cut++;
          }
        }
        let hit = 0;
        for (let bi = 0; bi < this.balls.length; bi++) {
          const b = this.balls[bi];
          const ov = rad2 + 0.86 * b.rad - vNorm(vSub(c, b.c));
          if (ov > 0) hit += ov;
        }
        const cost = cut + 60 * hit + 12 * vNorm(vSub(o2, o)) + 20 * (R - R2);
        if (best === null || cost < best.cost) {
          best = { cost, o2, R2, cut, c, rad: rad2 };
        }
      }

      const oUse = best.o2;
      const RUse = best.R2;
      this.balls.push({ c: best.c, rad: best.rad * 0.92 });
      const gid = this.sprout(oUse);
      const [fx, fy, fz] = this.frame(axis, rng.uniform(0, TAU));
      const t0 = Bouquet.tAt(oUse[1]);
      const nPetals = 19;
      const base = rng.normal3([42, 2, 13], [7, 1, 3]);
      const baseLin = lin(base[0], base[1], base[2]);
      for (let k = 0; k < nPetals; k++) {
        const q = k / (nPetals - 1);
        const sc = rng.uniform(0.85, 1.15);
        this.add(
          ROSE, oUse, fx, fy, fz, RUse, 0, k * 2.39996 + rng.normal(0, 0.16),
          [q, rng.uniform(0, TAU), rng.uniform(0.75, 1.25), 1.85 - 0.85 * q],
          [baseLin[0] * sc, baseLin[1] * sc, baseLin[2] * sc], M_ROSE, lin(116, 8, 30),
          [t0 + 0.12 * q, 0.35, t0 + 0.25, 0.9], RUse * RUse * (0.16 + 0.42 * q)
        );
      }
      this.todo.push({
        top: vSub(oUse, vScale(axis, 0.05)), axis, rad: 0.022, c0: [58, 82, 40], foot: true, own: -1, gid,
      });
    }

    berries(o, d) {
      const rng = this.rng;
      const own = new RNG(Math.floor(Math.abs(o[0] * 1e4)));
      const t0 = Bouquet.tAt(o[1]);
      this.sprout(o);
      this.stem(o, unit([d[0], d[1] + 0.5, d[2]]), 0.010, [70, 44, 30], false, -1, null);
      const pt = new Float64Array(3);
      for (let b = 0; b < 8; b++) {
        let v = unit(vAdd([d[0], d[1] + 0.5, d[2]], rng.normal3(0, 0.75)));
        const q = vAdd(o, rng.normal3(0, 0.02));
        let L = rng.uniform(0.08, 0.19);
        const z = rng.uniform(0.060, 0.080);
        let free = false, fx, fy, fz, tip;
        for (let k = 0; k < 60; k++) {
          [fx, fy, fz] = this.frame(v);
          tip = [
            q[0] + (fx[0] * 0.28 + fy[0] * 0.94) * L,
            q[1] + (fx[1] * 0.28 + fy[1] * 0.94) * L,
            q[2] + (fx[2] * 0.28 + fy[2] * 0.94) * L,
          ];
          pt[0] = tip[0] + v[0] * 0.015;
          pt[1] = tip[1] + v[1] * 0.015;
          pt[2] = tip[2] + v[2] * 0.015;
          free = this.gapMin(pt, -1, true) > 0.065;
          if (free) break;
          v = unit(vAdd([d[0], d[1] + 0.5, d[2]], own.normal3(0, 0.95)));
          L = own.uniform(0.08, 0.24);
        }
        if (!free) {
          rng.random(); rng.random();
          continue;
        }
        this.add(TUBE, q, fx, fy, fz, L, 0, 0, [0.0, 0.5, 0.0045, 0], lin(70, 44, 30), M_STAMEN,
          lin(80, 50, 34), [t0, 0.3, 0, 1], 0.004);
        this.add(TUBE, vSub(tip, vScale(v, 0.02)), fx, fy, fz, z, 0, 0, [0.0, 0.0, z * 0.44, 1],
          lin(66, 4, 16), M_BERRY, lin(140, 20, 34), [t0 + 0.1, 0.3, 0, 1], 0.010);
      }
    }

    foliage() {
      const rng = this.rng;
      const ptsFull = new Float64Array(20 * 3);
      const ptsSlice = new Float64Array(15 * 3);
      for (let i = 0; i < 58; i++) {
        const low = i < 22;
        const az = rng.uniform(0, TAU);
        const el = rad(low ? rng.uniform(-30, 10) : rng.uniform(0, 78));
        const d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
        let o;
        if (low) {
          const y = rng.uniform(-1.05, -0.25);
          const r0 = 0.10 + 0.26 * (y + 1.42);
          o = [r0 * Math.cos(az), y, r0 * Math.sin(az)];
        } else {
          o = [DOME_C[0] + d[0] * 0.60, DOME_C[1] + d[1] * 0.80, DOME_C[2] + d[2] * 0.60];
        }
        const L = rng.uniform(0.62, 1.05) * (low ? 0.85 : 1.0);
        let best = null;
        for (let k = 0; k < 50; k++) {
          const F = this.frame(
            unit(vAdd([d[0], d[1] + 0.55, d[2]], rng.normal3(0, 0.2 + 0.012 * k))),
            rng.uniform(0, TAU)
          );
          const b0 = rad(rng.uniform(0, 20));
          const b1 = rad(rng.uniform(45, 105));
          let sx = 0, sy = 0;
          for (let j = 0; j < 20; j++) {
            const x = (j + 0.5) / 20;
            const an = b0 + (b1 - b0) * Math.pow(x, 1.2);
            sx += (Math.sin(an) * L) / 20;
            sy += (Math.cos(an) * L) / 20;
            const px = o[0] + sx * F[0][0] + sy * F[1][0];
            const py = o[1] + sx * F[0][1] + sy * F[1][1];
            const pz = o[2] + sx * F[0][2] + sy * F[1][2];
            ptsFull[j * 3] = px;
            ptsFull[j * 3 + 1] = py;
            ptsFull[j * 3 + 2] = pz;
            if (!low && j >= 5) {
              const s = (j - 5) * 3;
              ptsSlice[s] = px; ptsSlice[s + 1] = py; ptsSlice[s + 2] = pz;
            }
          }
          const g = this.gapMin(low ? ptsFull : ptsSlice, -1, true);
          if (best === null || g > best.g) best = { g, F, b0, b1 };
          if (g > 0.07) break;
        }
        if (best.g < 0.0) continue;
        this.sprout(o);
        const t0 = Bouquet.tAt(o[1]) + 0.08;
        const [fx, fy, fz] = best.F;
        const cn = rng.normal3([30, 50, 30], 6);
        this.add(
          LEAF, o, fx, fy, fz, L, L * rng.uniform(0.060, 0.095), rng.uniform(0, TAU),
          [best.b0, best.b1, rng.uniform(4.0, 8.0) * rng.choiceSign(), rng.normal(0, 0.5)],
          lin(cn[0], cn[1], cn[2]), M_LEAF, lin(84, 100, 52),
          [t0, 0.4, t0, 0.8], L * L * 0.22
        );
      }
    }

    tie() {
      const rng = this.rng;
      this.gid = 0;
      const c0 = lin(74, 4, 16), c1 = lin(150, 60, 40);
      const t0 = Bouquet.tAt(-1.45);
      const ex = [1, 0, 0], ey = [0, 1, 0], ez = [0, 0, 1];
      const ys = [-1.512, -1.474, -1.434, -1.396, -1.356];
      for (let i = 0; i < ys.length; i++) {
        this.add(KNOT, [0, ys[i], 0], ex, ey, ez, 0.150 + 0.003 * (i % 2), 0.0255, i * 1.3,
          [0.007, 0, 0, 0], c0, M_SATIN, c1, [t0, 0.35, 0, 1], 0.12);
      }
      this.add(KNOT, [0, -1.434, 0], ex, ey, ez, 0.158, 0.027, 0.9,
        [0.060, 0, 0, 0], c0, M_SATIN, c1, [t0 + 0.05, 0.35, 0, 1], 0.12);

      const a = PI / 2 - this.spin.at(5.0) + 0.35;
      for (const [da, out, drop, w, amp] of [
        [-0.10, 0.30, -0.86, 0.052, 0.10],
        [0.35, 0.40, -0.70, 0.046, -0.12],
        [0.15, 0.16, -0.52, 0.038, 0.07],
      ]) {
        const f = [Math.cos(a + da), 0, Math.sin(a + da)];
        const r = [-f[2], 0, f[0]];
        const k = vAdd(TIE, vScale(f, 0.155));
        const sgn = amp >= 0 ? 1 : -1;
        this.add(
          RIBBON, k,
          [f[0] * 0.16, 0.02, f[2] * 0.16],
          [f[0] * 0.10 + r[0] * amp * 2.2, drop * 0.55, f[2] * 0.10 + r[2] * amp * 2.2],
          [f[0] * 0.12 + r[0] * out * sgn, drop, f[2] * 0.12 + r[2] * out * sgn],
          1.2, w, rng.uniform(0, TAU), [0, amp, 0, 0], c0, M_SATIN, c1, [t0 + 0.15, 0.4, 0, 1], 0.30
        );
      }
    }
  }

  // ---- Sway physics simulation ----
  class Sway {
    constructor(bq, spin) {
      this.HZ = 120;
      const STEP = 240;
      const PRE = 4.0;
      const AIR = 0.62;

      const n = bq.count;
      const R = bq.data;
      const kd = bq.kind;
      const gid = new Int32Array(n);
      for (let i = 0; i < n; i++) gid[i] = Math.round(R[i * 36 + 33]);

      const nA = bq.anchor.length;
      const A = new Float64Array(nA * 3);
      const ln = new Float64Array(nA);
      const up = new Float64Array(nA * 3);
      const tang = new Float64Array(nA * 3);
      const tPass = new Float64Array(nA);
      const near = new Float64Array(nA);
      const om = new Float64Array(nA);
      const rnd = new RNG(77);

      for (let i = 0; i < nA; i++) {
        const a = bq.anchor[i];
        A[i * 3] = a[0]; A[i * 3 + 1] = a[1]; A[i * 3 + 2] = a[2];
        const ax = a[0] - TIE[0], ay = a[1] - TIE[1], az = a[2] - TIE[2];
        const l = Math.hypot(ax, ay, az);
        ln[i] = l;
        up[i * 3] = ax / l; up[i * 3 + 1] = ay / l; up[i * 3 + 2] = az / l;
        om[i] = TAU * clamp((1.25 * 1.9) / l, 0.95, 2.1) * rnd.uniform(0.93, 1.07);
        const tn = Math.hypot(-a[2], a[0]) + 1e-9;
        tang[i * 3] = -a[2] / tn; tang[i * 3 + 1] = 0; tang[i * 3 + 2] = a[0] / tn;
        tPass[i] = T_HIT + ((clamp(a[1], Y_LOW, Y_TOP) - Y_LOW) / (Y_TOP - Y_LOW)) * (T_RISE - T_HIT);
        const hx = a[0] - bq.hero[0], hy = a[1] - bq.hero[1], hz = a[2] - bq.hero[2];
        near[i] = Math.exp(-(hx * hx + hy * hy + hz * hz) / (0.55 * 0.55));
      }

      const rib = [];
      const nrm = new Float64Array(n * 3);
      const f0 = new Float64Array(n);
      const gain = new Float64Array(n);
      const heroIdx = [];
      const antherIdx = [];

      for (let i = 0; i < n; i++) {
        const off = i * 36;
        const k = kd[i];
        if (k === RIBBON) rib.push(i);
        if (k === ANTHER) antherIdx.push(i);
        const mid = 0.5 * (R[off + 16] + R[off + 17]);
        const cm = Math.cos(mid), smid = Math.sin(mid);
        if (k === ROSE) {
          nrm[i * 3] = R[off + 8];
          nrm[i * 3 + 1] = R[off + 9];
          nrm[i * 3 + 2] = R[off + 10];
        } else {
          nrm[i * 3] = cm * R[off + 4] - smid * R[off + 8];
          nrm[i * 3 + 1] = cm * R[off + 5] - smid * R[off + 9];
          nrm[i * 3 + 2] = cm * R[off + 6] - smid * R[off + 10];
        }

        f0[i] = 3.0;
        gain[i] = 0.0;
        if (k === TEPAL) {
          f0[i] = rnd.uniform(1.7, 2.5);
          gain[i] = R[off + 18] === 0 ? 1.5 : 13.0; // bud vs open lily
          const hx = R[off] - bq.hero[0], hy = R[off + 1] - bq.hero[1], hz = R[off + 2] - bq.hero[2];
          if (Math.hypot(hx, hy, hz) < 0.16) heroIdx.push(i);
        } else if (k === LEAF) {
          f0[i] = rnd.uniform(1.1, 1.8);
          gain[i] = 11.0;
        } else if (k === TUBE) {
          f0[i] = rnd.uniform(2.8, 3.6);
          gain[i] = R[off + 19] > 0.5 ? 0.0 : 8.0; // berries vs filament
        } else if (k === ROSE) {
          f0[i] = 2.2 + 0.05 * (gid[i] % 7);
          gain[i] = 4.0;
        }
      }

      const wp = new Float64Array(n);
      for (let i = 0; i < n; i++) wp[i] = TAU * f0[i];

      this.heroGid = gid[heroIdx[0]];
      this.heroPatchIdx = 0;
      for (let i = 0; i < n; i++) {
        if (gid[i] === this.heroGid) { this.heroPatchIdx = i; break; }
      }

      const D = new Float64Array(nA * 3);
      const V = new Float64Array(nA * 3);
      const F = new Float64Array(nA * 3);
      const aArr = new Float64Array(nA * 3);
      const agArr = new Float64Array(nA * 3);
      const E = new Float64Array(rib.length * 3);
      const Wv = new Float64Array(rib.length * 3);
      const q = new Float64Array(n);
      const v = new Float64Array(n);

      const dt = 1 / STEP;
      const every = STEP / this.HZ; // 2
      const frames = Math.floor(T_END * this.HZ) + 2;
      this.frames = frames;
      this.n = n;
      this.tab = new Float32Array(frames * n * 4);

      const tipx = [TIE[0], TIE[1] - 0.6, TIE[2] + 0.2];
      const airModes = [
        [0.21, 1.0, 1.1, 0.5, 0.4, 0.4],
        [0.37, 0.7, -0.6, 0.9, 1.0, 2.1],
        [0.63, 0.45, 1.5, -0.7, 0.6, 4.0],
        [1.05, 0.25, -1.2, 1.4, 1.1, 1.2],
      ];

      const evalAir = (wx, wy, wz, t, out, idx) => {
        let ax = 0, ay = 0, az = 0;
        for (let m = 0; m < 4; m++) {
          const md = airModes[m];
          const w = TAU * md[0] * t - (wx * md[2] + wy * md[3] + wz * md[4]) + md[5];
          const g = md[1];
          ax += g * Math.sin(w);
          ay += g * 0.22 * Math.sin(1.3 * w + 1);
          az += g * 0.7 * Math.cos(w * 0.9 + md[5]);
        }
        out[idx] = ax * AIR;
        out[idx + 1] = ay * AIR;
        out[idx + 2] = az * AIR;
      };

      const startK = -Math.floor(PRE * STEP);
      const endK = (frames - 1) * every;
      const hAx = bq.heroAxis;
      const ribOm = TAU * 0.9;
      const ribOm2 = ribOm * ribOm;
      const ribDamp = 2 * 0.13 * ribOm;
      const arTmp = new Float64Array(3);

      for (let k = startK; k <= endK; k++) {
        const t = k * dt;
        const th = spin.at(clamp(t, 0, T_END));
        const cth = Math.cos(th), sth = Math.sin(th);
        const divePulse = 2.6 * Math.exp(-Math.pow((t - T_DIVE) / 0.13, 2));

        // Update stems
        for (let i = 0; i < nA; i++) {
          const i3 = i * 3;
          const lx = A[i3] + D[i3], ly = A[i3 + 1] + D[i3 + 1], lz = A[i3 + 2] + D[i3 + 2];
          // rotY(+th)
          const wx = cth * lx - sth * lz;
          const wz = sth * lx + cth * lz;
          evalAir(wx, ly, wz, t, arTmp, 0);
          // rotY(-th)
          let ax = cth * arTmp[0] + sth * arTmp[2];
          let ay = arTmp[1];
          let az = -sth * arTmp[0] + cth * arTmp[2];

          const passW = 1.5 * Math.exp(-Math.pow((t - tPass[i] - 0.15) / 0.34, 2));
          ax += tang[i3] * passW;
          az += tang[i3 + 2] * passW;

          // Save ag before dive push
          agArr[i3] = ax; agArr[i3 + 1] = ay; agArr[i3 + 2] = az;

          const dp = near[i] * divePulse;
          ax -= hAx[0] * dp;
          ay -= hAx[1] * dp;
          az -= hAx[2] * dp;

          const om2 = om[i] * om[i];
          const damp = 2 * 0.17 * om[i];
          let fx = ax - om2 * D[i3] - damp * V[i3];
          let fy = ay - om2 * D[i3 + 1] - damp * V[i3 + 1];
          let fz = az - om2 * D[i3 + 2] - damp * V[i3 + 2];

          const fDotU = fx * up[i3] + fy * up[i3 + 1] + fz * up[i3 + 2];
          fx -= up[i3] * fDotU;
          fy -= up[i3 + 1] * fDotU;
          fz -= up[i3 + 2] * fDotU;

          if (i === 0) { fx = 0; fy = 0; fz = 0; }
          F[i3] = fx; F[i3 + 1] = fy; F[i3 + 2] = fz;
          V[i3] += fx * dt; V[i3 + 1] += fy * dt; V[i3 + 2] += fz * dt;
          D[i3] += V[i3] * dt; D[i3 + 1] += V[i3 + 1] * dt; D[i3 + 2] += V[i3 + 2] * dt;
        }

        // Update petals
        let beatAcc = 0;
        for (let bi = 0; bi < BEATS.length; bi++) {
          const dtb = (t - BEATS[bi] - 0.14) / 0.09;
          beatAcc += 3.0 * Math.exp(-dtb * dtb);
        }
        for (let i = 0; i < n; i++) {
          const g3 = gid[i] * 3;
          const i3 = i * 3;
          const nx = nrm[i3], ny = nrm[i3 + 1], nz = nrm[i3 + 2];
          const agDot = agArr[g3] * nx + agArr[g3 + 1] * ny + agArr[g3 + 2] * nz;
          const fDot = F[g3] * nx + F[g3 + 1] * ny + F[g3 + 2] * nz;
          const wpi = wp[i];
          const acc = agDot * gain[i] - 1.3 * fDot - wpi * wpi * q[i] - 2 * 0.15 * wpi * v[i];
          v[i] += acc * dt;
        }
        if (beatAcc > 1e-9) {
          for (let hi = 0; hi < heroIdx.length; hi++) {
            v[heroIdx[hi]] += beatAcc * dt;
          }
        }
        for (let i = 0; i < n; i++) q[i] += v[i] * dt;

        // Update ribbons
        evalAir(tipx[0], tipx[1], tipx[2], t, arTmp, 0);
        const arx = (cth * arTmp[0] + sth * arTmp[2]) * 2.0;
        const arz = (-sth * arTmp[0] + cth * arTmp[2]) * 2.0;
        for (let ri = 0; ri < rib.length; ri++) {
          const r3 = ri * 3;
          Wv[r3] += (arx - ribOm2 * E[r3] - ribDamp * Wv[r3]) * dt;
          Wv[r3 + 1] += (-ribOm2 * E[r3 + 1] - ribDamp * Wv[r3 + 1]) * dt;
          Wv[r3 + 2] += (arz - ribOm2 * E[r3 + 2] - ribDamp * Wv[r3 + 2]) * dt;
          E[r3] += Wv[r3] * dt;
          E[r3 + 1] += Wv[r3 + 1] * dt;
          E[r3 + 2] += Wv[r3 + 2] * dt;
        }

        // Record frame
        if (k >= 0 && k % every === 0) {
          const f = (k / every) | 0;
          const fOff = f * n * 4;
          for (let i = 0; i < n; i++) {
            const g3 = gid[i] * 3;
            const o = fOff + i * 4;
            this.tab[o] = D[g3];
            this.tab[o + 1] = D[g3 + 1];
            this.tab[o + 2] = D[g3 + 2];
            this.tab[o + 3] = q[i];
          }
          for (let ri = 0; ri < rib.length; ri++) {
            const o = fOff + rib[ri] * 4;
            const r3 = ri * 3;
            this.tab[o] = E[r3];
            this.tab[o + 1] = E[r3 + 1];
            this.tab[o + 2] = E[r3 + 2];
          }
        }
      }

      // Anther stays on end of filament + soft tanh limit on petal angle
      for (let f = 0; f < frames; f++) {
        const fOff = f * n * 4;
        for (let ai = 0; ai < antherIdx.length; ai++) {
          const idx = antherIdx[ai];
          this.tab[fOff + idx * 4 + 3] = this.tab[fOff + (idx - 1) * 4 + 3];
        }
        for (let i = 0; i < n; i++) {
          const o = fOff + i * 4 + 3;
          this.tab[o] = 0.20 * Math.tanh(this.tab[o] / 0.20);
        }
      }
    }

    head(t) {
      const i = this.heroPatchIdx;
      const x = Math.min(Math.max(t, 0) * this.HZ, this.frames - 1.001);
      const f = Math.floor(x);
      const frac = x - f;
      const a = (f * this.n + i) * 4;
      const b = ((f + 1) * this.n + i) * 4;
      return [
        this.tab[a] * (1 - frac) + this.tab[b] * frac,
        this.tab[a + 1] * (1 - frac) + this.tab[b + 1] * frac,
        this.tab[a + 2] * (1 - frac) + this.tab[b + 2] * frac,
      ];
    }
  }

  Object.assign(FL, {
    TEPAL, TUBE, ANTHER, ROSE, LEAF, RIBBON, KNOT, STEM,
    M_LILY, M_ROSE, M_LEAF, M_SATIN, M_STAMEN, M_POLLEN, M_STEM, M_BERRY,
    TIE, Bouquet, Sway,
  });
})(window.FlameLily);
