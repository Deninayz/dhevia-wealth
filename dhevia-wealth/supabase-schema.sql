-- DHEVIA WEALTH schema (aman dijalankan ulang)
create extension if not exists pgcrypto;

create table if not exists public.transactions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check(type in ('income','expense')),
  amount numeric(18,2) not null check(amount>=0),
  transaction_date date not null default current_date,
  account_name text,
  created_at timestamptz not null default now());

create table if not exists public.installments(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  provider text,
  total_amount numeric(18,2) not null check(total_amount>=0),
  down_payment numeric(18,2) not null default 0 check(down_payment>=0),
  monthly_amount numeric(18,2) not null check(monthly_amount>=0),
  tenor_months integer,
  start_date date,
  due_day integer not null default 1 check(due_day between 1 and 31),
  paid_amount numeric(18,2) not null default 0,
  created_at timestamptz not null default now());

create table if not exists public.installment_payments(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  installment_id uuid not null references public.installments(id) on delete cascade,
  amount numeric(18,2) not null check(amount>0),
  payment_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now());

create index if not exists tx_user_date on public.transactions(user_id, transaction_date desc);
create index if not exists ins_user on public.installments(user_id, created_at desc);
create index if not exists pay_ins on public.installment_payments(installment_id);

alter table public.transactions enable row level security;
alter table public.installments enable row level security;
alter table public.installment_payments enable row level security;

drop policy if exists "transactions own rows" on public.transactions;
create policy "transactions own rows" on public.transactions for all
  using(auth.uid()=user_id) with check(auth.uid()=user_id);

drop policy if exists "installments own rows" on public.installments;
create policy "installments own rows" on public.installments for all
  using(auth.uid()=user_id) with check(auth.uid()=user_id);

-- Pembayaran hanya boleh untuk cicilan milik sendiri
drop policy if exists "payments own rows" on public.installment_payments;
create policy "payments own rows" on public.installment_payments for all
  using(auth.uid()=user_id)
  with check(auth.uid()=user_id and exists(
    select 1 from public.installments i where i.id=installment_id and i.user_id=auth.uid()));

-- paid_amount dihitung otomatis dari tabel pembayaran (atomik, tidak bisa tidak sinkron)
create or replace function public.sync_paid_amount() returns trigger
language plpgsql security definer set search_path=public as $$
declare iid uuid := coalesce(new.installment_id, old.installment_id);
begin
  update public.installments
     set paid_amount=coalesce((select sum(amount) from public.installment_payments where installment_id=iid),0)
   where id=iid;
  return null;
end $$;

drop trigger if exists trg_sync_paid on public.installment_payments;
create trigger trg_sync_paid after insert or update or delete on public.installment_payments
  for each row execute function public.sync_paid_amount();

-- Sinkronkan data lama (jika ada)
update public.installments i set paid_amount=coalesce(
  (select sum(amount) from public.installment_payments p where p.installment_id=i.id),0);

-- ===== Dompet usaha, metode pembayaran, pesanan pelanggan =====
alter table public.transactions add column if not exists wallet text not null default 'main' check (wallet in ('main','business'));
alter table public.transactions add column if not exists payment_method text;
alter table public.installment_payments add column if not exists payment_method text;

create table if not exists public.orders(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null,
  phone text,
  details text,
  total_amount numeric(18,2) not null default 0 check(total_amount>=0),
  paid_amount numeric(18,2) not null default 0,
  schedule_date date,
  remind_days integer not null default 1 check(remind_days between 0 and 30),
  done boolean not null default false,
  created_at timestamptz not null default now());

create table if not exists public.order_payments(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(18,2) not null check(amount>0),
  kind text not null default 'cicilan' check(kind in ('dp','cicilan','pelunasan')),
  payment_method text,
  payment_date date not null default current_date,
  created_at timestamptz not null default now());

create index if not exists ord_user on public.orders(user_id, schedule_date);
create index if not exists opay_ord on public.order_payments(order_id);
alter table public.orders enable row level security;
alter table public.order_payments enable row level security;

drop policy if exists "orders own rows" on public.orders;
create policy "orders own rows" on public.orders for all using(auth.uid()=user_id) with check(auth.uid()=user_id);

drop policy if exists "order payments own rows" on public.order_payments;
create policy "order payments own rows" on public.order_payments for all
  using(auth.uid()=user_id)
  with check(auth.uid()=user_id and exists(select 1 from public.orders o where o.id=order_id and o.user_id=auth.uid()));

create or replace function public.sync_order_paid() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_id uuid := coalesce(new.order_id, old.order_id);
begin
  update public.orders set paid_amount=coalesce((select sum(amount) from public.order_payments where order_id=v_id),0) where id=v_id;
  return null;
end $$;

drop trigger if exists trg_sync_order_paid on public.order_payments;
create trigger trg_sync_order_paid after insert or update or delete on public.order_payments
  for each row execute function public.sync_order_paid();
