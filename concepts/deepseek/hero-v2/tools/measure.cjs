const fs = require("fs"),
  out = require("./paths.cjs").out;
require("./common.cjs")(async (p, url) => {
  await p.route("**/check", (r) => r.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await p.goto(url + "check");
  const data = await p.evaluate("(" + fs.readFileSync(__dirname + "/../check-rig.js", "utf8") + ")()");
  for (const { samples, ...log } of data) {
    console.log(log);
    if (samples.length) {
      fs.writeFileSync(
        out + "motion-" + log.hz + ".csv",
        "tick,kneeX,kneeY,handX,handY,hairX,hairY\n" + samples.join("\n") + "\n",
      );
      for (const i of [1, 3, 5]) {
        const ds = samples.slice(1).map((r, j) => Math.hypot(r[i] - samples[j][i], r[i + 1] - samples[j][i + 1]));
        console.log(i, ds.filter((x) => !x).length, "repeat max", Math.max(...ds), ds.indexOf(Math.max(...ds)));
      }
    }
  }
});
