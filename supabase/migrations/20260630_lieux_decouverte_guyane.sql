create table if not exists public.lieux_decouverte_guyane (
  id text primary key,
  categorie text not null,
  nom text not null,
  description text not null,
  ville text not null,
  type text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists lieux_decouverte_guyane_ville_idx
  on public.lieux_decouverte_guyane (ville);

create index if not exists lieux_decouverte_guyane_categorie_idx
  on public.lieux_decouverte_guyane (categorie);

alter table public.lieux_decouverte_guyane enable row level security;

revoke all on public.lieux_decouverte_guyane from anon, authenticated;
