const { createApp } = require("./app");

const PORT = Number(process.env.PORT || 5002);
const app = createApp();

app.listen(PORT, "127.0.0.1", () => {
  console.log(`CareSync API listening at http://127.0.0.1:${PORT}`);
});
