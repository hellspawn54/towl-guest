require("/root/towl-guest/node_modules/dotenv").config({ path: "/root/towl-guest/.env" });
const db = require("/root/towl-guest/src/database.js");

setTimeout(async () => {
  const [qm] = await db.query(
    `SELECT id,item_class,display_name,category,quartermaster_rank,required_rank,
            token_cost,storable,deliverable,active
     FROM quartermaster_items
     WHERE LOWER(display_name) LIKE '%shed%' OR LOWER(item_class) LIKE '%shed%'
     ORDER BY id DESC LIMIT 20`
  );
  const [tpl] = await db.query(
    `SELECT id,template_key,display_name,required_level,price,template_file,object_count,active
     FROM base_structure_templates
     WHERE LOWER(display_name) LIKE '%shed%' OR LOWER(template_key) LIKE '%shed%'
     ORDER BY id DESC LIMIT 20`
  );
  const [player] = await db.query(
    `SELECT discord_id,xbox_gamertag,level,tokens
     FROM players
     WHERE LOWER(xbox_gamertag)=LOWER('HELLSPAWN54')
     LIMIT 1`
  );
  const [bases] = await db.query(
    `SELECT b.id,b.map_key,b.name,b.owner_gamertag,b.radius,m.xbox_gamertag,m.member_role
     FROM guard_base_members m
     JOIN guard_bases b ON b.id=m.guard_base_id
     WHERE LOWER(m.xbox_gamertag)=LOWER('HELLSPAWN54') AND b.status='active'`
  );
  const [settings] = await db.query(
    "SELECT setting_key,setting_value FROM server_settings WHERE setting_key='active_map'"
  );
  console.log(JSON.stringify({ settings, qm, tpl, player, bases }, null, 2));
  process.exit(0);
}, 1000);
