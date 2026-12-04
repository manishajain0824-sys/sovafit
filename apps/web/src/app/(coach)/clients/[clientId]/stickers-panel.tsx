import { streakLabel, type Units } from '@caltracker/shared';
import { StickerImg } from '@/components/sticker-img';
import { Card } from '@/components/ui';
import type { ClientStickers } from '@/lib/client-stickers';
import { PersonalBests } from './personal-bests';
import styles from './stickers-panel.module.css';

/** The client's streak, zoo book and personal bests (read-only; the phone earns them). */
export function StickersPanel({ data, units }: { data: ClientStickers; units: Units }) {
  return (
    <div className={styles.wrap}>
      <Card className={styles.card} aria-labelledby="streak-heading">
        <h2 id="streak-heading" className={styles.heading}>Streak &amp; stickers</h2>
        <p className={styles.streak}>
          <span aria-hidden="true">🔥 </span>
          {streakLabel(data.streak)}
        </p>
        {data.bestStreak > data.streak ? <p className={styles.caption}>Best: {data.bestStreak} weeks</p> : null}
        <p className={styles.caption}>
          Zoo book: {data.collected} of {data.total} stickers
        </p>
        {data.recent.length === 0 ? (
          <p className={styles.caption}>No stickers yet. They arrive as the client finishes workouts.</p>
        ) : (
          <ul className={styles.stickers} aria-label="Latest stickers">
            {data.recent.map((s) => (
              <li key={s.key} className={styles.sticker}>
                <StickerImg stickerKey={s.key} size={64} alt={s.name} />
                <span className={styles.stickerName}>{s.name}{s.shiny ? ' ✨' : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className={styles.card} aria-labelledby="bests-heading">
        <h2 id="bests-heading" className={styles.heading}>Personal bests</h2>
        <PersonalBests bests={data.bests} units={units} />
      </Card>
    </div>
  );
}
