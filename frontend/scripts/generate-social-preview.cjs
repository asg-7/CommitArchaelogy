const sharp = require("sharp");
const path = require("path");
const root = path.resolve(__dirname, "../..");
const background = Buffer.from(
  '<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">' +
  '<defs><radialGradient id="g"><stop stop-color="#1a1714"/><stop offset="1" stop-color="#0b0a09"/></radialGradient></defs>' +
  '<rect width="1200" height="630" fill="url(#g)"/>' +
  '<g transform="translate(64 66)" fill="none" stroke="#a78bfa" stroke-width="2"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5z"/><circle cx="12" cy="12" r="2.2" fill="#a78bfa"/></g>' +
  '<g font-family="Arial, sans-serif" fill="#ede6d5"><text x="64" y="220" font-size="59" font-weight="700">Commit</text><text x="64" y="285" font-size="59" font-weight="700">Archaeology</text></g>' +
  '<g font-family="Arial, sans-serif" fill="#b3ab9a" font-size="24"><text x="66" y="345">Explore code structure.</text><text x="66" y="378">Trace its history.</text></g>' +
  '<rect x="495" y="116" width="665" height="420" rx="8" fill="#3a352e"/>' +
  '</svg>'
);
async function main() {
  const graph = await sharp(path.join(root, "design/screens/readme-graph.png"))
    .resize(657, 410, { fit: "cover", position: "centre" }).png().toBuffer();
  await sharp(background).composite([{ input: graph, left: 499, top: 121 }])
    .png().toFile(path.join(root, "frontend/public/social-preview.png"));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
