import { redirect } from 'next/navigation';

// A raiz leva ao funil comercial (Kanban) — fonte única do funil.
export default function Home() {
  redirect('/comercial/funil');
}
