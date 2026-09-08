import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '@afx/core';
import { ingestAccession } from '../src/ingest.ts';
import type { AfdbClient, AfdbPrediction } from '../src/afdbClient.ts';

const SAMPLE_PREDICTION: AfdbPrediction = {
  entryId: 'AF-P12345-F1',
  uniprotAccession: 'P12345',
  uniprotDescription: 'Test protein',
  gene: 'TEST1',
  organismScientificName: 'Homo sapiens',
  taxId: 9606,
  uniprotSequence: 'MV',
  latestVersion: 4,
  cifUrl: 'https://example.com/test.cif',
  globalMetricValue: 80.0,
};

const SAMPLE_CIF = `data_TEST
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.pdbx_formal_charge
_atom_site.auth_seq_id
_atom_site.auth_comp_id
_atom_site.auth_asym_id
_atom_site.auth_atom_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . MET A 1 1 ? 1.0 1.0 1.0 1.00 80.00 ? 1 MET A N 1
ATOM 2 C CA . MET A 1 1 ? 1.0 1.0 1.0 1.00 80.00 ? 1 MET A CA 1
ATOM 3 N N . VAL A 1 2 ? 2.0 2.0 2.0 1.00 80.00 ? 2 VAL A N 1
ATOM 4 C CA . VAL A 1 2 ? 2.0 2.0 2.0 1.00 80.00 ? 2 VAL A CA 1
#
`;

function stubClient(cifText = SAMPLE_CIF): AfdbClient {
  return {
    async getPrediction() {
      return SAMPLE_PREDICTION;
    },
    async getStructure() {
      return cifText;
    },
  } as unknown as AfdbClient;
}

describe('ingestAccession: transactional integrity', () => {
  it('ingests accession and writes all entities atomically', async () => {
    const db = await openDb({ dbPath: ':memory:' });
    await migrate(db);

    const report = await ingestAccession('P12345', {
      db,
      client: stubClient(),
    });

    expect(report.outcome).toBe('ingested');
    expect(report.residues).toBe(2);

    const protein = await db.one('SELECT accession, entry_id FROM proteins WHERE accession = ?', ['P12345']);
    expect(protein).toBeDefined();

    const summary = await db.one('SELECT mean_plddt FROM confidence_summary WHERE accession = ?', ['P12345']);
    expect(summary?.mean_plddt).toBe(80);

    const residues = await db.all('SELECT residue_index FROM residues WHERE accession = ?', ['P12345']);
    expect(residues).toHaveLength(2);

    // Running again without force should skip cleanly
    const reingest = await ingestAccession('P12345', {
      db,
      client: stubClient(),
      force: false,
    });
    expect(reingest.outcome).toBe('skipped');

    await db.close();
  });

  it('does not skip an entry that only partially exists in the database', async () => {
    const db = await openDb({ dbPath: ':memory:' });
    await migrate(db);

    // Simulate an aborted partial ingest from before our transaction fix:
    // row exists in proteins, but confidence_summary was never written
    await db.exec(
      `INSERT INTO proteins (accession, entry_id, sequence_length, cif_url, ingested_at)
       VALUES ('P12345', 'AF-P12345-F1', 2, 'https://example.com', now())`
    );

    // Ingest without force should NOT skip, it should complete the ingest
    const report = await ingestAccession('P12345', {
      db,
      client: stubClient(),
      force: false,
    });

    expect(report.outcome).toBe('ingested');

    const summary = await db.one('SELECT mean_plddt FROM confidence_summary WHERE accession = ?', ['P12345']);
    expect(summary?.mean_plddt).toBe(80);

    await db.close();
  });
});
