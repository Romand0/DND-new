// 恢复妨碍名单 —— 休养效果的候选状态来源。
// 单一事实源：statusLibrary 中 effects[].type === 'healing_block' 的定义（治疗结算读取并归零）。
// statusLibrary 依赖浏览器 localStorage，Workers 端不可导入，此处以常量镜像并靠探针断言两边一致；
// 未来疾病/毒素类状态挂 healing_block effect 后，两边同步更新即可自动进名单。
export const RECOVERY_BLOCKING_STATUS_IDS: readonly string[] = ['no_heal'];

/** 判定一个状态定义是否属于恢复妨碍名单 */
export function isRecoveryBlockingStatusId(statusId: string): boolean {
  return RECOVERY_BLOCKING_STATUS_IDS.includes(statusId);
}
