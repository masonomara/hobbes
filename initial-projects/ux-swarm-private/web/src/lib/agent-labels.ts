import type { AgentResult } from '@/types/swarm'

export function buildAgentLabels(agents: AgentResult[]): Map<number, string> {
  const sorted = [...agents].sort((a, b) => a.agent_index - b.agent_index)
  const counts: Record<string, number> = {}
  const labels = new Map<number, string>()
  for (const agent of sorted) {
    counts[agent.user_type] = (counts[agent.user_type] ?? 0) + 1
    labels.set(agent.agent_index, `${agent.user_type} ${counts[agent.user_type]}`)
  }
  return labels
}
