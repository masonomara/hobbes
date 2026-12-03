import styles from './TokenBalance.module.css'

interface Props {
  tokens: number
}

export function TokenBalance({ tokens }: Props) {
  return <span className={styles.balance}>{tokens.toLocaleString()} tokens</span>
}
