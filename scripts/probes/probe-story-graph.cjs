// 探针：story-graph 节点网（连接建/删对称语义 / 邻接展开 / 悬空过滤 / 归一化兜底）
// 运行：QUIET=1 node scripts/probes/probe-story-graph.cjs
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

function scene(id, title, extra = {}) {
  return {
    id, chapterId: 'ch1', title, status: 'planned',
    time: { order: 0 }, location: { name: '' },
    roster: { characterIds: [], npcIds: [], absentCharacterIds: [] },
    snippets: [], plannedObjectives: [], plannedReward: {}, dependsOn: [],
    createdAt: 1, updatedAt: 1,
    ...extra,
  };
}

function arcOf(id, title, scenes) {
  return {
    id, campaignId: 'c1', title, summary: '', status: 'planned', kind: 'main',
    chapters: [{ id: 'ch1', title: '第一章', summary: '', order: 0, scenes, createdAt: 1, updatedAt: 1 }],
    createdBy: 'u1', createdAt: 1, updatedAt: 1,
  };
}

async function main() {
  const model = await jiti.import('@/lib/storyModel');
  const {
    createStoryScene, connectScenes, disconnectScenes, removeConnectionsTo,
    getAdjacentScenes, allScenes,
  } = model;

  // 1. 新建场景 connections 兜底为空数组
  const fresh = createStoryScene('ch1', 0);
  check('createStoryScene 兜底 connections=[]', Array.isArray(fresh.connections) && fresh.connections.length === 0, fresh.connections);

  // 2. connectScenes 追加单边 + label
  const a = arcOf('arc-a', '主线', [scene('s1', '大厅'), scene('s2', '酒馆')]);
  const arcWithEdge = connectScenes(a, 's1', 's2', '北门');
  const s1 = arcWithEdge.chapters[0].scenes[0];
  check('connectScenes 追加连接', s1.connections.length === 1 && s1.connections[0].toSceneId === 's2' && s1.connections[0].label === '北门', s1.connections);
  check('connectScenes 不修改对端（单向）', arcWithEdge.chapters[0].scenes[1].connections === undefined, arcWithEdge.chapters[0].scenes[1].connections);

  // 3. dedupe：同目标重复连接只保留一条（新的覆盖旧 label）
  const dedup = connectScenes(arcWithEdge, 's1', 's2', '南门');
  const d1 = dedup.chapters[0].scenes[0].connections;
  check('connectScenes 同目标去重', d1.length === 1 && d1[0].label === '南门', d1);

  // 4. 自连被 getAdjacentScenes 过滤
  const self = { ...a, chapters: [{ ...a.chapters[0], scenes: [{ ...scene('s1', '大厅'), connections: [{ toSceneId: 's1' }] }, scene('s2', '酒馆')] }] };
  check('getAdjacentScenes 过滤自连', getAdjacentScenes([self], 's1').length === 0, getAdjacentScenes([self], 's1'));

  // 5. 双向对称：同线内两端各存一条
  const bi = connectScenes(connectScenes(a, 's1', 's2', '北门'), 's2', 's1', '北门');
  const adj = getAdjacentScenes([bi], 's1');
  check('getAdjacentScenes 展开同线邻接', adj.length === 1 && adj[0].scene.id === 's2' && adj[0].label === '北门', adj.map(x => [x.scene.id, x.label]));
  check('双向对称：对端也可回走', getAdjacentScenes([bi], 's2').map(x => x.scene.id).join(',') === 's1', getAdjacentScenes([bi], 's2').map(x => x.scene.id));

  // 6. 跨线邻接：allScenes + getAdjacentScenes 跨 arc 查目标
  const arcB = arcOf('arc-b', '支线', [scene('s9', '地窖')]);
  const cross = connectScenes(a, 's1', 's9', '暗门');
  const crossAdj = getAdjacentScenes([cross, arcB], 's1');
  check('getAdjacentScenes 跨线展开', crossAdj.length === 1 && crossAdj[0].scene.id === 's9' && crossAdj[0].arc.id === 'arc-b', crossAdj.map(x => [x.arc?.id, x.scene.id]));

  // 7. 悬空连接被过滤（目标场景已删除）
  const dangling = getAdjacentScenes([cross], 's1');
  check('getAdjacentScenes 过滤悬空目标', dangling.length === 0, dangling.map(x => x.scene?.id));

  // 8. disconnectScenes 删边；不存在的目标无副作用
  const disconnected = disconnectScenes(bi, 's1', 's2');
  check('disconnectScenes 删除连接', (disconnected.chapters[0].scenes[0].connections ?? []).length === 0, disconnected.chapters[0].scenes[0].connections);
  check('disconnectScenes 对端保留（单向删）', disconnected.chapters[0].scenes[1].connections.length === 1);
  const noop = disconnectScenes(bi, 's1', 'nope');
  check('disconnectScenes 未知目标无操作', noop.chapters[0].scenes[0].connections.length === 1);

  // 9. removeConnectionsTo 清理所有指入连接
  const cleaned = removeConnectionsTo(bi, 's1');
  check('removeConnectionsTo 清理指入边', cleaned.chapters[0].scenes[1].connections.length === 0, cleaned.chapters[0].scenes[1].connections);
  check('removeConnectionsTo 保留其它节点数据', cleaned.chapters[0].scenes[0].id === 's1' && cleaned.chapters[0].scenes[0].connections.length === 1);

  // 10. allScenes 扁平化跨线
  const flat = allScenes([cross, arcB]);
  check('allScenes 扁平跨线场景', flat.length === 3 && flat.some(e => e.scene.id === 's9' && e.arc.id === 'arc-b'), flat.map(e => [e.arc.id, e.scene.id]));

  // 11. resolveNow 对已删场景降级自由推进（回归）
  const resolved = model.resolveNow({ sceneId: 's9' }, [cross]);
  check('resolveNow 悬空 sceneId 降级', resolved.scene === null && resolved.track === 'free', resolved);

  // 12. 归一化兜底：后端 _shared normalizeArc 无 connections 老数据 → []
  let normalizeArc;
  try {
    const shared = await jiti.import(path.resolve(__dirname, '../../functions/api/story/_shared.ts'));
    normalizeArc = shared.normalizeArc;
  } catch (e) {
    console.log('SKIP normalizeArc import failed: ' + e.message);
  }
  if (normalizeArc) {
    const oldArc = {
      id: 'arc-old', title: '老数据', chapters: [{
        id: 'ch1', title: '第一章', order: 0,
        scenes: [{ id: 's1', title: '旧场景', time: { order: 0 } }],
      }],
    };
    const norm = normalizeArc(oldArc, 'c1', 'u1', 1000);
    const nScene = norm.chapters[0].scenes[0];
    check('归一化老数据 connections 兜底为 []', Array.isArray(nScene.connections) && nScene.connections.length === 0, nScene.connections);

    const withConn = { ...oldArc, chapters: [{ ...oldArc.chapters[0], scenes: [{ ...oldArc.chapters[0].scenes[0], connections: [{ toSceneId: 's2', label: '北门' }, { toSceneId: '' }, { nope: 1 }] }] }] };
    const norm2 = normalizeArc(withConn, 'c1', 'u1', 1000);
    const conns2 = norm2.chapters[0].scenes[0].connections;
    check('归一化过滤非法连接项', conns2.length === 1 && conns2[0].toSceneId === 's2' && conns2[0].label === '北门', conns2);
  }

  console.log(`\nprobe-story-graph: ${pass} pass, ${fail} fail`);
  if (fail) { console.log('FAILURES: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
