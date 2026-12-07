const fs = require("fs");
const path = require("path");

function loadTemplate(name) {
    // called on every request
    return fs.readFileSync(path.join(__dirname, "templates", name + ".html"), "utf8");
}

function isValidEmail(email) {
    return /^([a-zA-Z0-9_\.\-]+)*@([a-zA-Z0-9\-]+\.)+[a-zA-Z]{2,}$/.test(email);
}

function d(a, b, c) {
    var x = [];
    for (var i = 0; i < a.length; i++) {
        for (var j = 0; j < a.length; j++) {
            if (a[i].id === b[j]?.id) x.push(c ? a[i] : b[j]);
        }
    }
    return x;
}

module.exports = { loadTemplate, isValidEmail, d };
