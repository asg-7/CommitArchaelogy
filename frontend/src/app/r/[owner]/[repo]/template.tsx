import styles from "@/components/app/InvestigationNavigation.module.css";

export default function RepositoryTemplate({ children }: { children: React.ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}
