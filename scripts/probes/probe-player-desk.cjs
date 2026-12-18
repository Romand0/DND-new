// 探针：玩家桌面主题派生（休整任务筛选 / 空桌面判定 / 结束即清空语义）
// 运行：QUIET=1 node scripts/probes/probe-player-desk.cjs
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

function msg(id, patch = {}) {
  return {
    id, type: 'task', status: 'pending', createdAt: 1, updatedAt: 1,
    payload: { taskKind: 'objective', characterId: 'c1', characterName: '阿尔', title: '手作：皮甲', detail: '', assignedAt: 1 },
    ...patch,
  };
}

async function main() {
  const { pickDowntimeDeskTasks, buildPlayerDeskTopics } = await jiti.import('@/lib/playerDeskModel');

  const dt = (id, extra = {}) => msg(id, { payload: { taskKind: 'objective', taskCategory: 'downtime', characterId: 'c1', characterName: '阿尔', title: '休整:' + id, detail: '', assignedAt: 1 }, ...extra });

  // 1. 待完成的 downtime 任务入选
  const tasks = [dt('d1'), dt('d2')];
  check('待完成休整任务入选', pickDowntimeDeskTasks(tasks, new Set()).map(m => m.id).join(',') === 'd1,d2');

  // 2. 非 downtime 任务不入选
  const obj = msg('o1', { payload: { taskKind: 'objective', taskCategory: 'objective', characterId: 'c1', characterName: '阿尔', title: '目标', detail: '', assignedAt: 1 } });
  const untag = msg('o2');
  check('非 downtime 任务不入选', pickDowntimeDeskTasks([obj, untag], new Set()).length === 0);

  // 3. 已答复 / 已取消的 downtime 任务不入选（结束即清空）
  const answered = dt('d3', { status: 'answered' });
  const cancelled = dt('d4', { status: 'cancelled' });
  check('已答复休整任务不入选', pickDowntimeDeskTasks([answered], new Set()).length === 0);
  check('已取消休整任务不入选', pickDowntimeDeskTasks([cancelled], new Set()).length === 0);

  // 4. 玩家本地标记完成的清空
  check('本地标记完成清空', pickDowntimeDeskTasks([dt('d1'), dt('d2')], new Set(['d1'])).map(m => m.id).join(',') === 'd2');

  // 5. 桌面聚合：空态判定（downtimeInvites 缺省视为空）
  const empty = buildPlayerDeskTopics({ currentRoom: null, shops: [], downtimeTasks: [] });
  check('四类都无 → 空桌面', empty.isEmpty === true && empty.combat === null);

  // 6. 任一主题存在 → 非空
  check('仅战斗 → 非空', buildPlayerDeskTopics({ currentRoom: { roomId: 'r1', title: '地精伏击', campaignId: 'c1', fromUserId: 'dm', createdAt: 1, updatedAt: 1 }, shops: [], downtimeTasks: [] }).isEmpty === false);
  check('仅商店 → 非空', buildPlayerDeskTopics({ currentRoom: null, shops: [{ id: 's1' }], downtimeTasks: [] }).isEmpty === false);
  check('仅休整 → 非空', buildPlayerDeskTopics({ currentRoom: null, shops: [], downtimeTasks: tasks }).isEmpty === false);
  check('仅休整期入口邀请 → 非空', buildPlayerDeskTopics({ currentRoom: null, shops: [], downtimeTasks: [], downtimeInvites: [{ characterId: 'c1', characterName: '阿尔', timerDays: 0, entries: [] }] }).isEmpty === false);

  // 7. 结束投送 → 派生清空（战斗房间 null + 商店关闭后列表空 + 任务完成 + 邀请收回）
  const afterEnd = buildPlayerDeskTopics({ currentRoom: null, shops: [], downtimeTasks: pickDowntimeDeskTasks([dt('d1', { status: 'answered' })], new Set()), downtimeInvites: [] });
  check('结束全部主题 → 回到空桌面', afterEnd.isEmpty === true);

  console.log(`\nprobe-player-desk: ${pass} pass, ${fail} fail`);
  if (fail) { console.log('FAILURES: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
