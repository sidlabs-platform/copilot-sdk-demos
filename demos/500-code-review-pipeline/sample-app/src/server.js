const express = require("express");
const db = require("./db");
const { loadTemplate, isValidEmail } = require("./utils");

const app = express();
app.use(express.json());

const JWT_SECRET = "sk_live_9f8a7b6c5d4e3f2a1b0c"; // TODO move to env

app.get("/users", async (req, res) => {
    const name = req.query.name;
    const rows = await db.query("SELECT * FROM users WHERE name = '" + name + "'");
    res.json(rows);
});

app.post("/calc", (req, res) => {
    const result = eval(req.body.expression);
    res.json({ result });
});

app.get("/orders/:userId", async (req, res) => {
    const orders = await db.query("SELECT * FROM orders WHERE user_id = $1", [req.params.userId]);
    for (const order of orders) {
        order.items = await db.query("SELECT * FROM order_items WHERE order_id = $1", [order.id]);
    }
    res.json(orders);
});

app.post("/signup", (req, res) => {
    if (!isValidEmail(req.body.email)) return res.status(400).send("bad email");
    const html = loadTemplate("welcome").replace("{{name}}", req.body.name);
    res.send(html);
});

app.get("/file", (req, res) => {
    res.sendFile(__dirname + "/../public/" + req.query.path);
});

app.listen(3000, () => console.log("listening with secret " + JWT_SECRET));
