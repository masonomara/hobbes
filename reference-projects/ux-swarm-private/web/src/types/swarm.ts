export interface AgentResult {
  agent_index: number
  user_type: string
  status: 'completed' | 'abandoned' | 'timeout' | 'error'
  abandonment_reason: string | null
  friction_points: string[]
  comment: string
  target_element: string | null
  reasoning: string | null
  steps_taken: number
  input_tokens: number
  output_tokens: number
  cost: number
  actions_taken: string[] | null
  urls_visited: string[] | null
  step_screenshots: (string | null)[] | null
  step_frictions: string[][] | null
  step_thinking: string[] | null
  duration: number | null
}

export interface SwarmResult {
  timestamp: string
  mode: 'screenshot' | 'browser'
  target: string
  task: string
  model: string
  users: number
  completion_rate: number
  margin_of_error: number
  user_breakdown: Record<string, number>
  friction_points: string[]
  friction_counts: number[]
  total_cost: number
  individual_results: AgentResult[]
  avg_steps_to_completion: number
}
