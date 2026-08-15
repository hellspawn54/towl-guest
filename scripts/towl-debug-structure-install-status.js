require("/root/towl-guest/node_modules/dotenv").config({ path: "/root/towl-guest/.env" });
const db = require("/root/towl-guest/src/database.js");

setTimeout(async () => {
  const [purchases] = await db.query(
    `SELECT p.*,t.template_key,t.display_name,b.map_key,b.name AS base_name,b.owner_gamertag,b.radius
     FROM base_structure_purchases p
     JOIN base_structure_templates t ON t.id=p.template_id
     JOIN guard_bases b ON b.id=p.guard_base_id
     ORDER BY p.id DESC LIMIT 10`
  );
  const [installations] = await db.query(
    `SELECT i.*,t.display_name
     FROM base_structure_installations i
     JOIN base_structure_templates t ON t.id=i.template_id
     ORDER BY i.id DESC LIMIT 10`
  ).catch(() => [[]]);
  const [deployLog] = await db.query(
    "SELECT * FROM base_structure_deploy_log ORDER BY id DESC LIMIT 10"
  ).catch(() => [[]]);
  console.log(JSON.stringify({ purchases, installations, deployLog }, null, 2));
  process.exit(0);
}, 1000);
