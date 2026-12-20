'use client';

import React, { useEffect, useState } from 'react';

interface ModelerProps {
  leaseId: string;
  apiBase: string;
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid rgba(15, 23, 42, 0.08)',
  borderRadius: '10px',
  padding: '16px',
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
};

const kpiGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: '14px'
};

const inputPanelStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
  gap: '14px',
  background: '#f8fafc',
  padding: '16px',
  borderRadius: '8px',
  border: '1px solid rgba(15, 23, 42, 0.06)'
};

const labelStyle: React.CSSProperties = {
  fontSize: '0.75rem',
  fontWeight: 700,
  color: 'var(--text-muted)',
  display: 'block',
  marginBottom: '4px'
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid rgba(15, 23, 42, 0.14)',
  borderRadius: '6px',
  padding: '8px 10px',
  fontSize: '0.85rem',
  background: '#ffffff',
  color: 'var(--foreground)'
};

function AuditTable({
  title,
  rows
}: {
  title: string;
  rows: Array<{ metric: string; status: string; standard: string; finding: string }>;
}) {
  return (
    <div style={cardStyle}>
      <h4 style={{ fontSize: '0.95rem', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--foreground)' }}>
        {title}
      </h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid rgba(15,23,42,0.08)', textAlign: 'left', color: 'var(--text-muted)' }}>
            <th style={{ padding: '8px 10px' }}>Engineering / Regulatory Dimension</th>
            <th style={{ padding: '8px 10px' }}>Status</th>
            <th style={{ padding: '8px 10px' }}>Standard</th>
            <th style={{ padding: '8px 10px' }}>Underwriting Verification</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item, idx) => {
            const passed = item.status.startsWith('PASS');
            return (
              <tr key={idx} style={{ borderBottom: '1px solid rgba(15,23,42,0.06)' }}>
                <td style={{ padding: '10px', fontWeight: 600, color: 'var(--foreground)' }}>{item.metric}</td>
                <td style={{ padding: '10px' }}>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '3px 8px',
                      borderRadius: '12px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      background: passed ? '#dcfce7' : '#fef3c7',
                      color: passed ? '#15803d' : '#b45309'
                    }}
                  >
                    {item.status}
                  </span>
                </td>
                <td style={{ padding: '10px', color: 'var(--text-muted)' }}>{item.standard}</td>
                <td style={{ padding: '10px', color: 'var(--foreground)' }}>{item.finding}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// =========================================================================
// 1. Utility-Scale Tidal Stream & MHK Substation & O&M Base Modeler
// =========================================================================
export function TidalStreamSubstationView({ leaseId, apiBase }: ModelerProps) {
  const [substationAcres, setSubstationAcres] = useState(24);
  const [quayRentPerAcre, setQuayRentPerAcre] = useState(38000);
  const [tidalMw, setTidalMw] = useState(180);
  const [tollingPerMwMo, setTollingPerMwMo] = useState(8400);
  const [berths, setBerths] = useState(6);
  const [berthLicense, setBerthLicense] = useState(245000);
  const [ancillaryUsd, setAncillaryUsd] = useState(740000);
  const [fercEscrow, setFercEscrow] = useState(540000);
  const [cableReserve, setCableReserve] = useState(410000);
  const [capRate, setCapRate] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/tidal-stream-substation-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          substation_quay_acres: substationAcres,
          quay_rent_per_acre_year_usd: quayRentPerAcre,
          tidal_array_mw: tidalMw,
          capacity_tolling_per_mw_month_usd: tollingPerMwMo,
          wet_storage_berths: berths,
          license_per_berth_year_usd: berthLicense,
          marine_inertia_ancillary_annual_usd: ancillaryUsd,
          ferc_marine_acoustic_escrow_annual_usd: fercEscrow,
          subsea_cable_cathodic_reserve_annual_usd: cableReserve,
          tidal_substation_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            ⚡ Tidal Stream & Marine Hydrokinetic (MHK) Substation & O&M Base
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Deterministic lunar-cycle capacity tolling, jack-up turbine wet-storage berths, FERC acoustic telemetry & subsea export cable reserves.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Tidal Substation'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Substation Quay (Acres)</label><input style={inputStyle} type="number" value={substationAcres} onChange={(e) => setSubstationAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Quay Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={quayRentPerAcre} onChange={(e) => setQuayRentPerAcre(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tidal Array (MW)</label><input style={inputStyle} type="number" value={tidalMw} onChange={(e) => setTidalMw(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Tolling ($/MW-Mo)</label><input style={inputStyle} type="number" value={tollingPerMwMo} onChange={(e) => setTollingPerMwMo(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wet-Storage Berths</label><input style={inputStyle} type="number" value={berths} onChange={(e) => setBerths(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Berth License ($/Yr)</label><input style={inputStyle} type="number" value={berthLicense} onChange={(e) => setBerthLicense(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Inertia Ancillary ($/Yr)</label><input style={inputStyle} type="number" value={ancillaryUsd} onChange={(e) => setAncillaryUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>FERC Acoustic Escrow ($)</label><input style={inputStyle} type="number" value={fercEscrow} onChange={(e) => setFercEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Subsea Cable Reserve ($)</label><input style={inputStyle} type="number" value={cableReserve} onChange={(e) => setCableReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Tolling: ${data.annual_tidal_capacity_tolling_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>OPERATING & MARINE RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>FERC Acoustic + Subsea Cable</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Berths: ${data.annual_wet_storage_berth_licenses_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.tidal_substation_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.tidal_substation_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.tidal_substation_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Marine Hydrokinetic & FERC Compliance Audit" rows={data.tidal_substation_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 2. Direct-Lithium Extraction (DLE) Geothermal Brine Refinery Modeler
// =========================================================================
export function DleLithiumRefineryView({ leaseId, apiBase }: ModelerProps) {
  const [campusAcres, setCampusAcres] = useState(64);
  const [campusRent, setCampusRent] = useState(35000);
  const [liohTonnes, setLiohTonnes] = useState(32000);
  const [liohRoyalty, setLiohRoyalty] = useState(215);
  const [wellheads, setWellheads] = useState(14);
  const [wellheadEasement, setWellheadEasement] = useState(115000);
  const [ira45xUsd, setIra45xUsd] = useState(1180000);
  const [uicEscrow, setUicEscrow] = useState(590000);
  const [sorbentReserve, setSorbentReserve] = useState(430000);
  const [capRate, setCapRate] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/dle-lithium-refinery-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brine_campus_acres: campusAcres,
          campus_rent_per_acre_year_usd: campusRent,
          annual_lioh_tonnes: liohTonnes,
          royalty_per_tonne_lioh_usd: liohRoyalty,
          reinjection_wellheads: wellheads,
          easement_per_wellhead_year_usd: wellheadEasement,
          ira_45x_mineral_concession_annual_usd: ira45xUsd,
          epa_uic_class_v_escrow_annual_usd: uicEscrow,
          dle_sorbent_membrane_reserve_annual_usd: sorbentReserve,
          dle_refinery_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🔥 Direct-Lithium Extraction (DLE) Geothermal Brine Refinery
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Zero-evaporation geothermal brine campus, LiOH tonnage royalties, reinjection wellhead easements, IRA 45X credit sharing & EPA UIC Class V escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate DLE Refinery'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Brine Campus (Acres)</label><input style={inputStyle} type="number" value={campusAcres} onChange={(e) => setCampusAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Campus Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={campusRent} onChange={(e) => setCampusRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LiOH Output (Tonnes/Yr)</label><input style={inputStyle} type="number" value={liohTonnes} onChange={(e) => setLiohTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>LiOH Royalty ($/Tonne)</label><input style={inputStyle} type="number" value={liohRoyalty} onChange={(e) => setLiohRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Reinjection Wellheads</label><input style={inputStyle} type="number" value={wellheads} onChange={(e) => setWellheads(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Wellhead Easement ($/Yr)</label><input style={inputStyle} type="number" value={wellheadEasement} onChange={(e) => setWellheadEasement(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>IRA 45X Concession ($/Yr)</label><input style={inputStyle} type="number" value={ira45xUsd} onChange={(e) => setIra45xUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>EPA UIC Class V Escrow ($)</label><input style={inputStyle} type="number" value={uicEscrow} onChange={(e) => setUicEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Sorbent Membrane Reserve ($)</label><input style={inputStyle} type="number" value={sorbentReserve} onChange={(e) => setSorbentReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>LiOH Royalty: ${data.annual_lioh_tonnage_royalty_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>OPERATING & UIC RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>EPA UIC Class V + Sorbent Media</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Wellheads: ${data.annual_wellhead_easements_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.dle_refinery_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.dle_refinery_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.dle_refinery_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="DLE Brine Reinjection & IRA 45X Compliance Audit" rows={data.dle_refinery_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 3. Automated Synthetic DNA & Enzymatic Oligonucleotide Foundry Modeler
// =========================================================================
export function SyntheticDnaFoundryView({ leaseId, apiBase }: ModelerProps) {
  const [cleanroomSqft, setCleanroomSqft] = useState(72000);
  const [cleanroomRent, setCleanroomRent] = useState(138.0);
  const [kilobases, setKilobases] = useState(4200000);
  const [kbRoyalty, setKbRoyalty] = useState(1.15);
  const [vaultSqft, setVaultSqft] = useState(22000);
  const [vaultRent, setVaultRent] = useState(105.0);
  const [solventFee, setSolventFee] = useState(960000);
  const [biosecurityEscrow, setBiosecurityEscrow] = useState(560000);
  const [hvacReserve, setHvacReserve] = useState(420000);
  const [capRate, setCapRate] = useState(6.0);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/synthetic-dna-foundry-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cleanroom_synthesis_sqft: cleanroomSqft,
          cleanroom_rent_per_sqft_year_usd: cleanroomRent,
          annual_kilobases_synthesized: kilobases,
          royalty_per_kilobase_usd: kbRoyalty,
          biosecurity_vault_sqft: vaultSqft,
          vault_rent_per_sqft_year_usd: vaultRent,
          solvent_recovery_infra_annual_usd: solventFee,
          hhs_biosecurity_screening_escrow_annual_usd: biosecurityEscrow,
          microfluidic_hvac_reserve_annual_usd: hvacReserve,
          dna_foundry_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🔬 Automated Synthetic DNA & Enzymatic Oligonucleotide Foundry
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            ISO-7 enzymatic synthesis cleanrooms, kilobase gene-fragment royalties, cold-vault biosecurity annex & HHS/IBGC sequence-screening escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate DNA Foundry'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Synthesis Cleanroom (SqFt)</label><input style={inputStyle} type="number" value={cleanroomSqft} onChange={(e) => setCleanroomSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cleanroom Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={cleanroomRent} onChange={(e) => setCleanroomRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Output (Kilobases)</label><input style={inputStyle} type="number" value={kilobases} onChange={(e) => setKilobases(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Kilobase)</label><input style={inputStyle} type="number" step="0.05" value={kbRoyalty} onChange={(e) => setKbRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Biosecurity Vault (SqFt)</label><input style={inputStyle} type="number" value={vaultSqft} onChange={(e) => setVaultSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Vault Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={vaultRent} onChange={(e) => setVaultRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Solvent Recovery Fee ($/Yr)</label><input style={inputStyle} type="number" value={solventFee} onChange={(e) => setSolventFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>HHS/IBGC Escrow ($)</label><input style={inputStyle} type="number" value={biosecurityEscrow} onChange={(e) => setBiosecurityEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Microfluidic Reserve ($)</label><input style={inputStyle} type="number" value={hvacReserve} onChange={(e) => setHvacReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Base-Pair Royalties: ${data.annual_base_pair_royalties_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>BIOSECURITY & HVAC RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>HHS IBGC Screening + Microfluidics</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Cleanroom: ${data.annual_cleanroom_synthesis_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.dna_foundry_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.dna_foundry_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.dna_foundry_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Enzymatic Synthesis & HHS Biosecurity Compliance Audit" rows={data.dna_foundry_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 4. Autonomous Electric Harbor Tug & Port Charging Basin Modeler
// =========================================================================
export function ElectricTugBasinView({ leaseId, apiBase }: ModelerProps) {
  const [basinAcres, setBasinAcres] = useState(18);
  const [basinRent, setBasinRent] = useState(54000);
  const [assistCycles, setAssistCycles] = useState(14500);
  const [cycleFee, setCycleFee] = useState(340);
  const [slips, setSlips] = useState(8);
  const [slipRent, setSlipRent] = useState(210000);
  const [bessConcession, setBessConcession] = useState(790000);
  const [uscgEscrow, setUscgEscrow] = useState(440000);
  const [fenderReserve, setFenderReserve] = useState(330000);
  const [capRate, setCapRate] = useState(5.75);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/electric-tug-basin-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          waterfront_basin_acres: basinAcres,
          basin_rent_per_acre_year_usd: basinRent,
          annual_assist_cycles: assistCycles,
          charge_fee_per_assist_cycle_usd: cycleFee,
          drydock_control_slips: slips,
          rent_per_slip_year_usd: slipRent,
          port_bess_carbon_concession_annual_usd: bessConcession,
          uscg_autonomous_nfpa855_escrow_annual_usd: uscgEscrow,
          fender_pantograph_crane_reserve_annual_usd: fenderReserve,
          electric_tug_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🚢 Autonomous Electric Harbor Tug & Zero-Emission Charging Basin
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            6 MW marine megawatt charging, harbor escort-assist throughput fees, shore-control drydock slips & USCG/NFPA 855 pier BESS escrow.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Tug Basin'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Waterfront Basin (Acres)</label><input style={inputStyle} type="number" value={basinAcres} onChange={(e) => setBasinAcres(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Basin Rent ($/Acre/Yr)</label><input style={inputStyle} type="number" value={basinRent} onChange={(e) => setBasinRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Assist Cycles</label><input style={inputStyle} type="number" value={assistCycles} onChange={(e) => setAssistCycles(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Charge Fee ($/Cycle)</label><input style={inputStyle} type="number" value={cycleFee} onChange={(e) => setCycleFee(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Control & Drydock Slips</label><input style={inputStyle} type="number" value={slips} onChange={(e) => setSlips(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Rent per Slip ($/Yr)</label><input style={inputStyle} type="number" value={slipRent} onChange={(e) => setSlipRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Port BESS & Carbon ($/Yr)</label><input style={inputStyle} type="number" value={bessConcession} onChange={(e) => setBessConcession(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>USCG / NFPA 855 Escrow ($)</label><input style={inputStyle} type="number" value={uscgEscrow} onChange={(e) => setUscgEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Fender & Crane Reserve ($)</label><input style={inputStyle} type="number" value={fenderReserve} onChange={(e) => setFenderReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Marine Charging: ${data.annual_marine_charge_fees_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>MARINE & BESS RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>USCG Autonomous + Fender/Pantograph</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Slips: ${data.annual_control_slip_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.electric_tug_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.electric_tug_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.electric_tug_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Autonomous Marine & Port Electrification Compliance Audit" rows={data.electric_tug_compliance_audit || []} />
        </>
      )}
    </div>
  );
}

// =========================================================================
// 5. Automated Green-Hydrogen Flat-Glass & Float Furnace Campus Modeler
// =========================================================================
export function GreenGlassFurnaceView({ leaseId, apiBase }: ModelerProps) {
  const [hallSqft, setHallSqft] = useState(280000);
  const [hallRent, setHallRent] = useState(26.0);
  const [glassTonnes, setGlassTonnes] = useState(310000);
  const [glassRoyalty, setGlassRoyalty] = useState(14.5);
  const [culletRailUsd, setCulletRailUsd] = useState(1120000);
  const [orcEsgUsd, setOrcEsgUsd] = useState(810000);
  const [neshapEscrow, setNeshapEscrow] = useState(520000);
  const [refractoryReserve, setRefractoryReserve] = useState(460000);
  const [capRate, setCapRate] = useState(6.25);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const runModel = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/leases/${leaseId}/green-glass-furnace-modeler`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          float_hall_sqft: hallSqft,
          hall_rent_per_sqft_year_usd: hallRent,
          annual_glass_tonnes: glassTonnes,
          royalty_per_tonne_glass_usd: glassRoyalty,
          cullet_rail_spur_concession_annual_usd: culletRailUsd,
          orc_waste_heat_esg_annual_usd: orcEsgUsd,
          epa_neshap_h2_burner_escrow_annual_usd: neshapEscrow,
          tin_bath_refractory_reserve_annual_usd: refractoryReserve,
          green_glass_cap_rate_pct: capRate
        })
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runModel();
  }, [leaseId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--foreground)' }}>
            🏭 Green-Hydrogen Flat-Glass & Low-Carbon Float Furnace Campus
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            H2-oxyfuel float furnace hall, architectural & solar-glass tonnage royalties, high-cullet rail yard, ORC waste-heat & tin-bath refractory sinking reserves.
          </p>
        </div>
        <button className="btn-primary" onClick={runModel} disabled={loading}>
          {loading ? 'Modeling...' : 'Recalculate Float Glass'}
        </button>
      </div>

      <div style={inputPanelStyle}>
        <div><label style={labelStyle}>Float Hall (SqFt)</label><input style={inputStyle} type="number" value={hallSqft} onChange={(e) => setHallSqft(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Hall Rent ($/SqFt/Yr)</label><input style={inputStyle} type="number" value={hallRent} onChange={(e) => setHallRent(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Annual Glass (Tonnes)</label><input style={inputStyle} type="number" value={glassTonnes} onChange={(e) => setGlassTonnes(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Royalty ($/Tonne)</label><input style={inputStyle} type="number" step="0.5" value={glassRoyalty} onChange={(e) => setGlassRoyalty(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Cullet & Rail Spur ($/Yr)</label><input style={inputStyle} type="number" value={culletRailUsd} onChange={(e) => setCulletRailUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>ORC Waste-Heat ESG ($/Yr)</label><input style={inputStyle} type="number" value={orcEsgUsd} onChange={(e) => setOrcEsgUsd(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>NESHAP / H2 Escrow ($)</label><input style={inputStyle} type="number" value={neshapEscrow} onChange={(e) => setNeshapEscrow(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Refractory Reserve ($)</label><input style={inputStyle} type="number" value={refractoryReserve} onChange={(e) => setRefractoryReserve(Number(e.target.value))} /></div>
        <div><label style={labelStyle}>Exit Cap Rate (%)</label><input style={inputStyle} type="number" step="0.05" value={capRate} onChange={(e) => setCapRate(Number(e.target.value))} /></div>
      </div>

      {data && (
        <>
          <div style={kpiGridStyle}>
            <div style={cardStyle}>
              <div style={labelStyle}>GROSS LANDLORD REVENUE</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>${data.total_landlord_gross_revenue_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Glass Royalty: ${data.annual_glass_tonnage_royalty_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>EMISSIONS & REFRACTORY RESERVES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>-${data.total_operating_reserves_annual_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>EPA NESHAP H2 + Tin-Bath Relining</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>STABILIZED NET OPERATING INCOME</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#059669' }}>${data.net_operating_income_usd.toLocaleString()}/yr</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Float Hall: ${data.annual_float_hall_rent_usd.toLocaleString()}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>INSTITUTIONAL VALUATION (@ {data.green_glass_cap_rate_pct}%)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#4f46e5' }}>${(data.green_glass_valuation_usd / 1e6).toFixed(2)}M</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>${data.green_glass_valuation_usd.toLocaleString()}</div>
            </div>
          </div>
          <AuditTable title="Green-Hydrogen Float Furnace & Cullet Compliance Audit" rows={data.green_glass_compliance_audit || []} />
        </>
      )}
    </div>
  );
}
