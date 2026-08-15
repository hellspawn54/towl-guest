const db=require("../database.js");
async function queueEscalationReview(profileId,rule,score,result){
  if(!["ban_review","auto_ban","blacklist"].includes(rule.action_type))return;
  const [open]=await db.query(`SELECT id FROM intelligence_review_queue
    WHERE intelligence_profile_id=? AND review_type=? AND status='pending' LIMIT 1`,
    [profileId,rule.action_type]);
  if(open.length)return;
  await db.query(`INSERT INTO intelligence_review_queue
    (intelligence_profile_id,review_type,recommended_action,reason,threat_score,evidence_json,status)
    VALUES (?,?,?,?,?,?,'pending')`,[
      profileId,rule.action_type,rule.display_name,
      `CIS reached threat score ${score}. Review before severe enforcement.`,
      score,JSON.stringify({ruleKey:rule.rule_key,result})
    ]);
}
module.exports={queueEscalationReview};
