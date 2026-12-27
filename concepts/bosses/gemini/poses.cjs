const poses = {};
for (const n of ["gold", "pink"]) {
  const k = n + "_";
  for (const state of [
    "stand",
    "glide",
    "fire",
    "aim",
    "dash",
    "cancel",
    "hurt",
    "half",
    "kneel",
    "limits",
    "limits_back",
  ]) {
    const layers = (poses[k + state] = []),
      add = (key, x, y, a = 0, m = false, sx = 1, sy = 1) =>
        layers.push([
          key,
          Math.round(627 + x * 2),
          Math.round(627 + y * 2),
          a,
          m,
          sx,
          sy,
        ]);
    const aim = state === "aim",
      fire = state === "fire",
      half = state === "half",
      hurt = state === "hurt",
      glide = state === "glide",
      ext = state === "limits" ? 1 : state === "limits_back" ? -1 : 0;
    const blade = k + (half ? "blade_broken" : "blade");
    if (state === "dash") {
      for (let i = 0; i < 4; i++)
        add(blade, 301 + i * 55, -86 + 40 * i, 90, false, 0.56, 1);
      add(k + "dash", 11, 6, 0, false, 1, 1.08);
      continue;
    }
    if (state === "kneel") {
      add(k + "kneel", 4, 0);
      continue;
    }
    const dy = aim ? 54 : glide ? -12 : 0,
      hx = aim ? -19 : 0,
      hy = -99 + dy,
      tilt = hurt ? -10 : ext * 10 + (aim ? -5 : 0);
    const shift = (x, y, a, u, v) => [
      x + u * Math.cos((a * Math.PI) / 180) - v * Math.sin((a * Math.PI) / 180),
      y + v * Math.cos((a * Math.PI) / 180) + u * Math.sin((a * Math.PI) / 180),
    ];
    for (let i = -3; i <= 3; i++) {
      let a = i * (fire ? 22 : 29);
      add(
        blade,
        Math.sin((a * Math.PI) / 180) * (aim ? 192 : 214),
        -174 + dy - (aim ? 143 : 197) * Math.cos((a * Math.PI) / 180),
        a,
        false,
        aim ? 0.69 : 0.85,
        aim ? 0.76 : 1,
      );
    }
    add(
      k + "tail",
      65,
      43,
      glide ? 8 : ext * 8,
      false,
      fire ? 0.63 : 0.91,
      1.22,
    );
    for (const side of [-1, 1]) {
      add(
        k + "hair",
        hx * 0.5 - side * 3,
        -184 + dy,
        ext * side * 4,
        side === 1,
        fire ? 0.84 : 0.92,
        aim ? 0.83 : 1,
      );
      add(
        "boot",
        side * 56,
        36 + dy * 0.45,
        glide ? side * -10 : 0,
        side === 1,
        1,
        aim ? 0.8 : 1,
      );
    }
    add("gown", 0, -27 + dy, 0, false, 1, aim ? 0.68 : 0.91);
    function arm(side) {
      const x = side * (aim ? 55 : 45),
        y = -74 + dy,
        a = fire
          ? -side * (side < 0 ? 132 : 94)
          : aim
            ? -side * 12
            : glide
              ? side === 1
                ? -56
                : 6
              : ext
                ? side * 60 * ext
                : -side * 31;
      const b = aim
        ? side * 43
        : fire
          ? a + (side === 1 ? -3 : -14)
          : a + (glide ? -10 : 0);
      add(
        k + "arm",
        x,
        y,
        a,
        side === 1,
        1,
        fire ? (side === 1 ? 1.23 : 1.87) : 1,
      );
      const [u, v] = shift(x, y, a, 0, fire ? (side === 1 ? 54 : 82) : 44);
      add(
        k + "cuff",
        u,
        v,
        b,
        side === 1,
        1,
        aim ? 0.93 : fire && side < 0 ? 0.97 : 0.86,
      );
      if (n === "pink") add("cuff_star", ...shift(u, v, b, 0, 24), b);
    }
    arm(-1);
    arm(1);
    const head = (name, x = 0, y = 0, a = 0, m = false, sx = 1, sy = 1) =>
      add(name, ...shift(hx, hy, tilt, x, y), tilt + a, m, sx, sy);
    for (const side of [-1, 1])
      head(
        k + "ear",
        side * 66,
        -139,
        hurt ? side * 61 : side * 5,
        side === -1,
        1,
        aim ? 1.1 : 1.35,
      );
    head(k + "curl", -5, -153);
    head(k + "smirk");
    if (hurt || half || aim || state === "cancel")
      head(k + (hurt ? "hurt" : state === "cancel" ? "shock" : "focus"));
    if (half) {
      head(k + "curl", -105, -54, -67, false, 0.6, 0.56);
      head(k + "curl", 117, -65, 65, true, 0.63, 0.61);
    }
    head(half ? "pin_broken" : "pin", 95, -114);
  }
}
module.exports = poses;
