import type { LucideIcon } from "lucide-react";
import styles from "./portal.module.css";

export function HubTitle({ icon: Icon, title, description }: {
  icon: LucideIcon;
  title: string;
  description?: string;
}) {
  return (
    <div className={styles.heading}>
      <Icon aria-hidden="true" />
      <div>
        <h1 className="font-serif-cn">{title}</h1>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}
