import styles from './insights.module.css';

export default function Loading() {
  return <div className={styles.page} aria-busy="true" />;
}
