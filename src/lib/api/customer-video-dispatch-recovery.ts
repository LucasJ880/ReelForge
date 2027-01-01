import type { CustomerRecoveryAction } from "@/lib/contracts/customer-api";

export interface DispatchRecoveryInput {
  retryable: boolean;
  action: CustomerRecoveryAction;
}

/**
 * 要不要换一个新的提交标识：服务端明说「这次什么都没留下」才换——可以再交的，和额度用完了的
 * （加了额度、退回来一条、到了下个月，同一份脚本还得交得上）。重复出片由故事板的占用挡着。
 * 还在处理、要先改内容、要人工核对的都守着原来的标识——换了，服务端就认不出说的是同一次。
 */
export function shouldResetDispatchAttempt({ retryable, action }: DispatchRecoveryInput): boolean {
  return action === "view_usage" || (retryable && (action === "retry" || action === "wait"));
}
