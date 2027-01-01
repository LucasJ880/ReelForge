import { commitRestitch, prepareRestitch, type StitchResult } from "../../src/lib/services/stitch-service";

/** 只重拼的两步连着走一遍：先只读检查，再写入（接口在两步之间做限频）。 */
export async function restitchReadyFinalVideo(
  finalVideoId: string,
  patch: unknown,
  options: { now?: Date } = {},
): Promise<StitchResult> {
  return commitRestitch(await prepareRestitch(finalVideoId, patch), options);
}
