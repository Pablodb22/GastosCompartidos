import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { PieChart } from "@/components/charts";
import { HeaderActions } from "@/components/header-actions";
import { IconSparkle, IconUsers } from "@/components/icons";
import { MonthNav } from "@/components/month-nav";
import { beneficiaryOf, formatEUR } from "@/lib/calc";
import type { PersonId } from "@/lib/config";
import { getCouple, listExpensesBetween, listMonthsWithData, purgeExpired } from "@/lib/expenses";
import { getMe } from "@/lib/me";
import { formatDate, formatMonth, getRetention, lastDayOfMonth } from "@/lib/periods";
import { paidBreakdown, pieFor, sectionBreakdown, type PaidGroup, type SectionGroup } from "@/lib/stats";

export const metadata: Metadata = { title: "Gráficos · Cuentas en pareja" };

export default function ChartsPage({ searchParams }: PageProps<"/graficos">) {
  return (
    <>
      <AppHeader
        active="graficos"
        actions={
          <Suspense>
            <HeaderActions />
          </Suspense>
        }
      />
      <main className="pb-nav mx-auto w-full max-w-3xl flex-1 px-4 pt-4 sm:px-6 sm:pt-6">
        <h1 className="mb-1 text-[22px] font-extrabold tracking-tight">Gráficos</h1>
        <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-[20px] bg-seg" aria-busy="true" />}>
          <Charts searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

type Who = "1" | "2" | "pareja";

async function Charts({ searchParams }: { searchParams: PageProps<"/graficos">["searchParams"] }) {
  const { mes, quien } = await searchParams;
  const retention = getRetention();
  const [couple, me] = await Promise.all([getCouple(), getMe(), purgeExpired(retention)]);
  const month = typeof mes === "string" && retention.months.includes(mes) ? mes : retention.currentMonth;
  const who: Who = quien === "1" || quien === "2" || quien === "pareja" ? quien : String(me ?? 1) as Who;
  const [all, monthsWithData] = await Promise.all([
    listExpensesBetween(`${month}-01`, lastDayOfMonth(month)),
    listMonthsWithData(),
  ]);
  const monthName = formatMonth(month).split(" ")[0].toLowerCase();
  const pie = pieFor(all, month, who === "pareja" ? "pareja" : (Number(who) as PersonId));
  const names = couple.names;

  const hrefFor = (w: Who) => {
    const params = new URLSearchParams({ quien: w });
    if (month !== retention.currentMonth) params.set("mes", month);
    return `/graficos?${params.toString()}`;
  };

  // «Dato»: lo que cada uno se ha dado en caprichos propios (ocio solo suyo).
  const own = (p: PersonId) =>
    all.filter((e) => e.seccion === "ocio" && beneficiaryOf(e) === p).reduce((a, e) => a + e.importe, 0);
  const ownAmount = who === "pareja" ? 0 : own(Number(who) as PersonId);
  const isMe = who !== "pareja" && Number(who) === me;
  let fact: string | null = null;
  if (who !== "pareja" && ownAmount > 0) {
    fact = `Dato: este mes ${isMe ? "te has dado" : `${names[Number(who) as PersonId]} se ha dado`} ${formatEUR(ownAmount)} en caprichos propios. Nadie juzga (la app, un poco).`;
  } else if (who === "pareja" && pie.ocioTotal > 0) {
    fact = `Dato: en pareja habéis gastado ${formatEUR(pie.ocioTotal)} en ocio. Se nota que os queréis (y que os gusta salir).`;
  }

  const options: { id: Who; label: string }[] = [
    { id: "1", label: names[1] },
    { id: "2", label: names[2] },
    { id: "pareja", label: "En pareja" },
  ];

  return (
    <div className="space-y-3">
      <MonthNav
        basePath="/graficos"
        month={month}
        currentMonth={retention.currentMonth}
        firstMonth={retention.months[0]}
        monthsWithData={monthsWithData}
        query={{ quien: who }}
      />

      <nav className="seg" aria-label="Ver gráfico de">
        {options.map((o) => (
          <Link
            key={o.id}
            href={hrefFor(o.id)}
            aria-current={who === o.id ? "page" : undefined}
            className={`seg-item truncate py-2.5! aria-[current=page]:bg-white aria-[current=page]:font-bold aria-[current=page]:text-brand aria-[current=page]:shadow-[0_1px_3px_rgb(28_26_46/0.15)]`}
          >
            {o.label}
          </Link>
        ))}
      </nav>

      <section className="card p-5" aria-labelledby="quien">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-extrabold text-white ${
              who === "1" ? "bg-p1" : who === "2" ? "bg-p2" : "bg-brand"
            }`}
          >
            {who === "pareja" ? <IconUsers className="h-5 w-5" /> : names[Number(who) as PersonId].slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="quien" className="truncate text-base font-extrabold">
              {who === "pareja" ? "En pareja" : names[Number(who) as PersonId]}
            </h2>
            <p className="text-[12.5px] text-mute">
              {who === "pareja" ? `Gastos comunes de ${monthName}` : `${isMe ? "Tu" : "Su"} parte de ${monthName}`}
            </p>
          </div>
          <p className="text-2xl font-extrabold tracking-tight tabular-nums">{formatEUR(pie.total)}</p>
        </div>
        <div className="mt-4">
          <PieChart
            slices={pie.slices}
            total={pie.total}
            ocioTotal={pie.ocioTotal}
            title={`${who === "pareja" ? "En pareja" : names[Number(who) as PersonId]}: gastos de ${monthName}`}
          />
        </div>
      </section>

      <SectionBreakdownCard groups={sectionBreakdown(all, month, who === "pareja" ? "pareja" : (Number(who) as PersonId))} partial={who !== "pareja"} />

      {who !== "pareja" && (
        <PaidBreakdownCard
          data={paidBreakdown(all, month, Number(who) as PersonId)}
          name={names[Number(who) as PersonId]}
          otherName={names[Number(who) === 1 ? 2 : 1]}
          isMe={isMe}
          monthName={monthName}
        />
      )}

      {fact && (
        <p className="flex items-center gap-2.5 rounded-2xl bg-brand-soft px-3.5 py-3 text-[13px] leading-snug font-semibold text-[#3b2a9e]">
          <IconSparkle className="h-5 w-5 shrink-0" />
          {fact}
        </p>
      )}
    </div>
  );
}

function PaidBreakdownCard({
  data,
  name,
  otherName,
  isMe,
  monthName,
}: {
  data: ReturnType<typeof paidBreakdown>;
  name: string;
  otherName: string;
  isMe: boolean;
  monthName: string;
}) {
  const rows: { key: string; title: string; hint: string; group: PaidGroup; dot: string }[] = [
    {
      key: "self",
      title: isMe ? "Pagado por ti, para ti" : `Pagado por ${name}, para ${name}`,
      hint: "Tus caprichos y gastos solo tuyos: no se reparten.",
      group: data.self,
      dot: "bg-brand",
    },
    {
      key: "other",
      title: isMe ? `Pagado por ti, para ${otherName}` : `Pagado por ${name}, para ${otherName}`,
      hint: `${otherName} te lo debe.`,
      group: data.other,
      dot: "bg-p2",
    },
    {
      key: "couple",
      title: isMe ? "Pagado por ti, para la pareja" : `Pagado por ${name}, para la pareja`,
      hint: "Gastos de los dos: se reparten.",
      group: data.couple,
      dot: "bg-comida",
    },
  ];
  if (!isMe) rows[1].hint = `${otherName} se lo debe a ${name}.`;
  if (!isMe) rows[0].hint = "Gastos solo suyos: no se reparten.";
  return (
    <section className="card p-5" aria-labelledby="desglose">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="desglose" className="text-base font-extrabold">
          Desglose de lo pagado
        </h2>
        <p className="text-lg font-extrabold tabular-nums">{formatEUR(data.total)}</p>
      </div>
      <p className="text-[12.5px] text-mute">
        Lo que {isMe ? "has pagado tú" : `ha pagado ${name}`} en {monthName}, según para quién era.
      </p>
      {data.total <= 0 ? (
        <p className="mt-4 rounded-xl bg-field px-4 py-6 text-center text-sm font-semibold text-mute">
          {isMe ? "Este mes todavía no has pagado nada." : `${name} no ha pagado nada este mes.`}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line2">
          {rows.map(({ key, title, hint, group, dot }) => (
            <li key={key} className="py-2.5">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-[4px] ${dot}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-tight font-bold">{title}</span>
                    <span className="block text-xs font-medium text-mute">
                      {group.count === 0 ? "Ninguno" : group.count === 1 ? "1 gasto" : `${group.count} gastos`}
                      {data.total > 0 && group.total > 0 && ` · ${Math.round((group.total / data.total) * 100)} %`}
                    </span>
                  </span>
                  <span className="text-[15px] font-extrabold tabular-nums">{formatEUR(group.total)}</span>
                </summary>
                <div className="mt-2 rounded-xl bg-field px-3 py-2.5">
                  <p className="text-xs font-medium text-mute">{hint}</p>
                  {key === "couple" && group.count > 0 && (
                    <p className="mt-1 text-xs font-semibold text-ink2">
                      {isMe ? "Tu parte" : `Parte de ${name}`}: {formatEUR(group.selfShare ?? 0)} · adelantado por {otherName}:{" "}
                      {formatEUR(group.otherShare ?? 0)}
                    </p>
                  )}
                  {group.items.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[13px]">
                      {group.items.map((i) => (
                        <li key={i.id} className="flex justify-between gap-3">
                          <span className="min-w-0 truncate font-medium">
                            <span className="text-mute">{formatDate(i.fecha)}</span> · {i.concepto}
                          </span>
                          <span className="shrink-0 font-bold tabular-nums">{formatEUR(i.importe)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SECTION_LABEL = { fijos: "Gastos fijos", comida: "Compra", ocio: "Ocio" } as const;
const SECTION_DOT = { fijos: "bg-fijos", comida: "bg-comida", ocio: "bg-ocio" } as const;

function SectionBreakdownCard({ groups, partial }: { groups: SectionGroup[]; partial: boolean }) {
  const total = groups.reduce((a, g) => a + g.total, 0);
  return (
    <section className="card p-5" aria-labelledby="desglose-apartados">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="desglose-apartados" className="text-base font-extrabold">
          Desglose por apartado
        </h2>
        <p className="text-lg font-extrabold tabular-nums">{formatEUR(total)}</p>
      </div>
      <p className="text-[12.5px] text-mute">
        Cada gasto del mes, agrupado en fijos, compra y ocio.{partial ? " Se cuenta solo la parte que le toca." : ""}
      </p>
      <ul className="mt-3 divide-y divide-line2">
        {groups.map((g) => (
          <li key={g.section} className="py-2.5">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-[4px] ${SECTION_DOT[g.section]}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-tight font-bold">{SECTION_LABEL[g.section]}</span>
                  <span className="block text-xs font-medium text-mute">
                    {g.count === 0 ? "Ninguno" : g.count === 1 ? "1 gasto" : `${g.count} gastos`}
                    {total > 0 && g.total > 0 && ` · ${Math.round((g.total / total) * 100)} %`}
                  </span>
                </span>
                <span className="text-[15px] font-extrabold tabular-nums">{formatEUR(g.total)}</span>
              </summary>
              {g.items.length > 0 && (
                <ul className="mt-2 space-y-1 rounded-xl bg-field px-3 py-2.5 text-[13px]">
                  {g.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">
                        <span className="text-mute">{formatDate(i.fecha)}</span> · {i.concepto}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {formatEUR(i.valor)}
                        {Math.abs(i.valor - i.importe) >= 0.01 && (
                          <span className="ml-1 font-medium text-mute">de {formatEUR(i.importe)}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
