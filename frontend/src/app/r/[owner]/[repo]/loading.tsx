import styles from "@/components/app/InvestigationNavigation.module.css";

export default function RepositoryLoading() {
  return (
    <div className={styles.loading} role="status" aria-label="Loading repository view">
      <span>Loading repository view…</span>
      <div className={styles.skeleton} style={{ width: "48%" }} />
      <div className={styles.skeleton} style={{ width: "92%" }} />
      <div className={styles.skeleton} style={{ width: "72%" }} />
    </div>
  );
}
