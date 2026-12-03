import styles from './Input.module.css'

interface InputBaseProps {
  label?: string
  labelStyle?: React.CSSProperties
}

export interface InputProps extends InputBaseProps, React.InputHTMLAttributes<HTMLInputElement> {}
export interface TextareaProps extends InputBaseProps, React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

export function Input({ label, labelStyle, ...props }: InputProps) {
  return (
    <div className={styles.field}>
      {label && <label className={styles.label} style={labelStyle}>{label}</label>}
      <input className={styles.input} {...props} />
    </div>
  )
}

export function Textarea({ label, rows = 3, ...props }: TextareaProps) {
  return (
    <div className={styles.textareaField}>
      {label && <label className={styles.label}>{label}</label>}
      <textarea className={`${styles.input} ${styles.textarea}`} rows={rows} {...props} />
    </div>
  )
}
