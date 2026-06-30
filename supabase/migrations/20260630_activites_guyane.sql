create table if not exists public.activites_guyane (
  id text primary key,
  categorie text not null,
  nom text not null,
  description text not null,
  ville text not null,
  type text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists activites_guyane_ville_idx
  on public.activites_guyane (ville);

create index if not exists activites_guyane_categorie_idx
  on public.activites_guyane (categorie);

alter table public.activites_guyane enable row level security;

revoke all on public.activites_guyane from anon, authenticated;
