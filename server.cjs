const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const file =
  process.env.CALENDAR_FILE || path.join(__dirname, ".calendar.json");
const hash = (x) => crypto.createHash("sha256").update(x).digest();
const valid = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().startsWith(d);
http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    function send(status, data) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    }
    try {
      const url = req.url.split("?")[0];
      if (url != "/api/calendar") {
        const name =
          url === "/"
            ? "index.html"
            : url === "/admin"
              ? "admin.html"
              : url.slice(1);
        if (
          !/^(index\.html|admin\.html|signature\.jpg|payment\.png|\d+\.jpg)$/.test(
            name,
          ) ||
          !fs.existsSync(path.join(__dirname, name))
        )
          return send(404, "Missing");
        res.setHeader(
          "Content-Type",
          name.endsWith("html")
            ? "text/html; charset=utf-8"
            : name.endsWith("png")
              ? "image/png"
              : "image/jpeg",
        );
        return fs.createReadStream(path.join(__dirname, name)).pipe(res);
      }
      const read = () =>
        fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
      if (req.method === "GET") return send(200, read());
      const password = process.env.ADMIN_PASSWORD;
      if (
        req.method !== "POST" ||
        !password ||
        !crypto.timingSafeEqual(
          hash(req.headers.authorization || ""),
          hash("Bearer " + password),
        )
      )
        return send(403, "Check the admin password or server configuration.");
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return send(413, "Too large");
      }
      const { unit, start, end, state } = JSON.parse(body);
      if (
        ![0, 1, 2].includes(unit) ||
        !valid(start) ||
        !valid(end) ||
        end <= start ||
        Date.parse(end) - Date.parse(start) > 366 * 86400000 ||
        !["open", "blocked", "unknown"].includes(state)
      )
        return send(400, "Choose a valid range of up to 366 nights.");
      const data = read();
      for (let t = Date.parse(start); t < Date.parse(end); t += 86400000) {
        const d = new Date(t).toISOString().slice(0, 10);
        const row = (data[d] ??= ["unknown", "unknown", "unknown"]);
        if (unit === 2) row.fill(state);
        else {
          row[unit] = state;
          row[2] = row.slice(0, 2).includes("blocked") ? "blocked" : "unknown";
        }
      }
      fs.writeFileSync(file + ".tmp", JSON.stringify(data));
      fs.renameSync(file + ".tmp", file);
      send(200, data);
    } catch {
      send(500, "Calendar unavailable. Check server storage.");
    }
  })
  .listen(process.env.PORT || 3000);
