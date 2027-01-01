import type { CustomerRecoveryAction } from "@/lib/contracts/customer-api";

export interface DispatchRecoveryInput {
  retryable: boolean;
  action: CustomerRecoveryAction;
}

/**
 * 要不要换一个新的提交标识：只在服务端明说「这次什么都没留下，可以再交」的时候换，重复出片由故事板的占用挡着。
 * 还在处理、要先改内容、要人工核对的都守着原来的标识——换了，服务端就认不出说的是同一次。
 */
export function shouldResetDispatchAttempt(
  failure: DispatchRecoveryInput,
): boolean {
  return failure.retryable && (failure.action === "retry" || failure.action === "wait");
}
