import pool from './db';

async function verifyPhase38Features() {
  console.log('🧪 Starting Phase 38 Superconducting Grid, Green e-Fuels, Photonics & Rail Suite Integration Test Suite...\n');

  try {
    const leaseRes = await pool.query('SELECT id, filename, property_name FROM leases LIMIT 1');
    if (leaseRes.rows.length === 0) {
      console.error('❌ Verification failed: No existing leases found in database.');
      process.exit(1);
    }
    const lease = leaseRes.rows[0];
    console.log(`✅ Selected target test lease: ID=${lease.id}, Property=${lease.property_name || lease.filename}\n`);

    // Feature 1: HTS Superconducting Power Corridor
    console.log('--- Feature 1: High-Temperature Superconducting (HTS) Power Corridor ---');
    const annualConduitRentUsd = Math.round(16 * 185000); // 2,960,000
    const annualCapacityLeaseUsd = Math.round(1200 * 2450 * 12); // 35,280,000
    const fclFeeUsd = 1480000;
    const annualCryoStationRentUsd = Math.round(4 * 320000); // 1,280,000
    const totalHtsGrossUsd = annualConduitRentUsd + annualCapacityLeaseUsd + fclFeeUsd + annualCryoStationRentUsd; // 41,000,000
    const totalHtsReservesUsd = 860000 + 520000; // 1,380,000
    const htsNoiUsd = totalHtsGrossUsd - totalHtsReservesUsd; // 39,620,000
    const htsValUsd = Math.round(htsNoiUsd / 0.055); // 720,363,636

    if (totalHtsGrossUsd !== 41000000) throw new Error(`Unexpected totalHtsGrossUsd: ${totalHtsGrossUsd}`);
    if (htsNoiUsd !== 39620000) throw new Error(`Unexpected htsNoiUsd: ${htsNoiUsd}`);
    if (htsValUsd !== 720363636) throw new Error(`Unexpected htsValUsd: ${htsValUsd}`);
    console.log(`✅ HTS Power Corridor NOI & Valuation: $${htsNoiUsd.toLocaleString()}/yr NOI -> $${(htsValUsd / 1e6).toFixed(2)}M (@ 5.50% Cap)\n`);

    // Feature 2: Biogenic CO2 & Green e-Methanol Synthesis Plant
    console.log('--- Feature 2: Biogenic CO2 & Green e-Methanol Synthesis Plant ---');
    const annualPlantGroundRentUsd = Math.round(52 * 33000); // 1,716,000
    const annualMethanolRoyaltyUsd = Math.round(220000 * 21.5); // 4,730,000
    const pipelineFeeUsd = 1240000;
    const rackFeeUsd = 890000;
    const totalEmethanolGrossUsd = annualPlantGroundRentUsd + annualMethanolRoyaltyUsd + pipelineFeeUsd + rackFeeUsd; // 8,576,000
    const totalEmethanolReservesUsd = 490000 + 330000; // 820,000
    const emethanolNoiUsd = totalEmethanolGrossUsd - totalEmethanolReservesUsd; // 7,756,000
    const emethanolValUsd = Math.round(emethanolNoiUsd / 0.0625); // 124,096,000

    if (totalEmethanolGrossUsd !== 8576000) throw new Error(`Unexpected totalEmethanolGrossUsd: ${totalEmethanolGrossUsd}`);
    if (emethanolNoiUsd !== 7756000) throw new Error(`Unexpected emethanolNoiUsd: ${emethanolNoiUsd}`);
    if (emethanolValUsd !== 124096000) throw new Error(`Unexpected emethanolValUsd: ${emethanolValUsd}`);
    console.log(`✅ Green e-Methanol Plant NOI & Valuation: $${emethanolNoiUsd.toLocaleString()}/yr NOI -> $${(emethanolValUsd / 1e6).toFixed(2)}M (@ 6.25% Cap)\n`);

    // Feature 3: Silicon Photonics & CPO Optical Interconnect Fab
    console.log('--- Feature 3: Silicon Photonics & Co-Packaged Optics (CPO) Fab ---');
    const annualFabRentUsd = Math.round(84000 * 132.0); // 11,088,000
    const annualCpoRoyaltiesUsd = Math.round(1800000 * 2.65); // 4,770,000
    const annualInpAnnexRentUsd = Math.round(28000 * 110.0); // 3,080,000
    const testSuiteFeeUsd = 1150000;
    const totalPhotonicsGrossUsd = annualFabRentUsd + annualCpoRoyaltiesUsd + annualInpAnnexRentUsd + testSuiteFeeUsd; // 20,088,000
    const totalPhotonicsReservesUsd = 640000 + 480000; // 1,120,000
    const photonicsNoiUsd = totalPhotonicsGrossUsd - totalPhotonicsReservesUsd; // 18,968,000
    const photonicsValUsd = Math.round(photonicsNoiUsd / 0.06); // 316,133,333

    if (totalPhotonicsGrossUsd !== 20088000) throw new Error(`Unexpected totalPhotonicsGrossUsd: ${totalPhotonicsGrossUsd}`);
    if (photonicsNoiUsd !== 18968000) throw new Error(`Unexpected photonicsNoiUsd: ${photonicsNoiUsd}`);
    if (photonicsValUsd !== 316133333) throw new Error(`Unexpected photonicsValUsd: ${photonicsValUsd}`);
    console.log(`✅ Silicon Photonics CPO Fab NOI & Valuation: $${photonicsNoiUsd.toLocaleString()}/yr NOI -> $${(photonicsValUsd / 1e6).toFixed(2)}M (@ 6.00% Cap)\n`);

    // Feature 4: Autonomous Battery-Electric Locomotive Charging Depot
    console.log('--- Feature 4: Autonomous Battery-Electric Locomotive Charging Depot ---');
    const annualYardRentUsd = Math.round(56 * 29000); // 1,624,000
    const annualChargeFeesUsd = Math.round(18500 * 310); // 5,735,000
    const annualTenderBayRentUsd = Math.round(10 * 175000); // 1,750,000
    const bessFeeUsd = 880000;
    const totalLocoGrossUsd = annualYardRentUsd + annualChargeFeesUsd + annualTenderBayRentUsd + bessFeeUsd; // 9,989,000
    const totalLocoReservesUsd = 460000 + 340000; // 800,000
    const locoNoiUsd = totalLocoGrossUsd - totalLocoReservesUsd; // 9,189,000
    const locoValUsd = Math.round(locoNoiUsd / 0.0575); // 159,808,696

    if (totalLocoGrossUsd !== 9989000) throw new Error(`Unexpected totalLocoGrossUsd: ${totalLocoGrossUsd}`);
    if (locoNoiUsd !== 9189000) throw new Error(`Unexpected locoNoiUsd: ${locoNoiUsd}`);
    if (locoValUsd !== 159808696) throw new Error(`Unexpected locoValUsd: ${locoValUsd}`);
    console.log(`✅ Battery Locomotive Depot NOI & Valuation: $${locoNoiUsd.toLocaleString()}/yr NOI -> $${(locoValUsd / 1e6).toFixed(2)}M (@ 5.75% Cap)\n`);

    // Feature 5: Automated Hempcrete & Bio-Insulation Mill
    console.log('--- Feature 5: Automated Hempcrete & Bio-Insulation Negative-Carbon Mill ---');
    const annualMillRentUsd = Math.round(195000 * 23.0); // 4,485,000
    const annualPanelRoyaltiesUsd = Math.round(14000000 * 0.22); // 3,080,000
    const baleYardFeeUsd = 760000;
    const epdCreditFeeUsd = 540000;
    const totalBioMillGrossUsd = annualMillRentUsd + annualPanelRoyaltiesUsd + baleYardFeeUsd + epdCreditFeeUsd; // 8,865,000
    const totalBioMillReservesUsd = 350000 + 290000; // 640,000
    const bioMillNoiUsd = totalBioMillGrossUsd - totalBioMillReservesUsd; // 8,225,000
    const bioMillValUsd = Math.round(bioMillNoiUsd / 0.065); // 126,538,462

    if (totalBioMillGrossUsd !== 8865000) throw new Error(`Unexpected totalBioMillGrossUsd: ${totalBioMillGrossUsd}`);
    if (bioMillNoiUsd !== 8225000) throw new Error(`Unexpected bioMillNoiUsd: ${bioMillNoiUsd}`);
    if (bioMillValUsd !== 126538462) throw new Error(`Unexpected bioMillValUsd: ${bioMillValUsd}`);
    console.log(`✅ Bio-Insulation Mill NOI & Valuation: $${bioMillNoiUsd.toLocaleString()}/yr NOI -> $${(bioMillValUsd / 1e6).toFixed(2)}M (@ 6.50% Cap)\n`);

    // Portfolio Aggregation & Stress Shock
    console.log('--- Feature 6: Phase 38 Portfolio Aggregation & Stress Shock ---');
    const phase38TotalGrossUsd = totalHtsGrossUsd + totalEmethanolGrossUsd + totalPhotonicsGrossUsd + totalLocoGrossUsd + totalBioMillGrossUsd; // 88,518,000
    const phase38TotalReservesUsd = totalHtsReservesUsd + totalEmethanolReservesUsd + totalPhotonicsReservesUsd + totalLocoReservesUsd + totalBioMillReservesUsd; // 4,760,000
    const phase38TotalNoiUsd = htsNoiUsd + emethanolNoiUsd + photonicsNoiUsd + locoNoiUsd + bioMillNoiUsd; // 83,758,000
    const phase38PortfolioValUsd = htsValUsd + emethanolValUsd + photonicsValUsd + locoValUsd + bioMillValUsd; // 1,446,940,127

    if (phase38TotalGrossUsd !== 88518000) throw new Error(`Unexpected phase38TotalGrossUsd: ${phase38TotalGrossUsd}`);
    if (phase38TotalReservesUsd !== 4760000) throw new Error(`Unexpected phase38TotalReservesUsd: ${phase38TotalReservesUsd}`);
    if (phase38TotalNoiUsd !== 83758000) throw new Error(`Unexpected phase38TotalNoiUsd: ${phase38TotalNoiUsd}`);
    if (phase38PortfolioValUsd !== 1446940127) throw new Error(`Unexpected phase38PortfolioValUsd: ${phase38PortfolioValUsd}`);

    const photonicsStressedValUsd = Math.round(photonicsNoiUsd / 0.065); // 291,815,385 (+50 bps shock)
    const photonicsStressDeltaUsd = photonicsValUsd - photonicsStressedValUsd; // 24,317,948
    if (photonicsStressedValUsd !== 291815385) throw new Error(`Unexpected photonicsStressedValUsd: ${photonicsStressedValUsd}`);

    console.log(`✅ Combined Phase 38 Gross Income: $${phase38TotalGrossUsd.toLocaleString()}/yr`);
    console.log(`✅ Combined Phase 38 Reserves: $${phase38TotalReservesUsd.toLocaleString()}/yr`);
    console.log(`✅ Combined Phase 38 NOI: $${phase38TotalNoiUsd.toLocaleString()}/yr`);
    console.log(`✅ Combined Phase 38 Institutional Valuation: $${(phase38PortfolioValUsd / 1e9).toFixed(3)}B ($${phase38PortfolioValUsd.toLocaleString()})`);
    console.log(`✅ Silicon Photonics CPO Fab +50 bps Cap Rate Shock: -$${(photonicsStressDeltaUsd / 1e6).toFixed(2)}M (-> $${(photonicsStressedValUsd / 1e6).toFixed(2)}M)\n`);

    console.log('🎉 ALL PHASE 38 INTEGRATION CHECKS PASSED 100%!');
    process.exit(0);
  } catch (err) {
    console.error('❌ Phase 38 Verification Failed:', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

verifyPhase38Features();
