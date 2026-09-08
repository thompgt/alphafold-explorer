import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCifPlddt, threeToOne } from '../src/cifPlddt.ts';

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures/AF-P69905-F1-truncated.cif',
);
const cif = fs.readFileSync(FIXTURE, 'utf8');

describe('parseCifPlddt', () => {
  it('reads one residue per label_seq_id', () => {
    const { residues } = parseCifPlddt(cif);
    expect(residues).toHaveLength(20);
    expect(residues.map((r) => r.residueIndex)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });

  it('takes pLDDT from the CA atom and converts residue names', () => {
    const { residues } = parseCifPlddt(cif);
    // Values verified against the published AF-P69905-F1 v6 model.
    expect(residues[0]).toEqual({ residueIndex: 1, aminoAcid: 'M', plddt: 65.38 });
    expect(residues[1]).toEqual({ residueIndex: 2, aminoAcid: 'V', plddt: 91.12 });
    expect(residues[3]).toEqual({ residueIndex: 4, aminoAcid: 'S', plddt: 98.5 });
    expect(residues[19]).toEqual({ residueIndex: 20, aminoAcid: 'A', plddt: 96.38 });
  });

  it('reconstructs the N-terminal sequence', () => {
    const { residues } = parseCifPlddt(cif);
    expect(residues.map((r) => r.aminoAcid).join('')).toBe('MVLSPADKTNVKAAWGKVGA');
  });

  it('falls back to the atom average when no CA atom is present', () => {
    const noCa = cif
      .split('\n')
      .filter((line) => !/^ATOM\s+\d+\s+C\s+CA\s/.test(line))
      .join('\n');
    const { residues } = parseCifPlddt(noCa);
    expect(residues).toHaveLength(20);
    // AlphaFold writes the same pLDDT on every atom of a residue, so the mean matches.
    expect(residues[0]?.plddt).toBe(65.38);
  });

  it('returns nothing for input with no atom_site loop', () => {
    expect(parseCifPlddt('data_EMPTY\n#\n').residues).toEqual([]);
  });

  it('maps unknown residue codes to X', () => {
    expect(threeToOne('ALA')).toBe('A');
    expect(threeToOne('MSE')).toBe('M');
    expect(threeToOne('ZZZ')).toBe('X');
  });

  it('isolates the primary chain in a multi-chain CIF and does not collide residue indices', () => {
    const multiChainCif = `data_MULTIMER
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
ATOM 3 N N . GLY B 1 1 ? 2.0 2.0 2.0 1.00 40.00 ? 1 GLY B N 1
ATOM 4 C CA . GLY B 1 1 ? 2.0 2.0 2.0 1.00 40.00 ? 1 GLY B CA 1
#
`;
    // Default parses first chain (Chain A): MET with 80.00 pLDDT, NOT corrupted by GLY 40.00
    const parsedA = parseCifPlddt(multiChainCif);
    expect(parsedA.residues).toHaveLength(1);
    expect(parsedA.residues[0]).toEqual({ residueIndex: 1, aminoAcid: 'M', plddt: 80 });

    // Explicitly requesting Chain B
    const parsedB = parseCifPlddt(multiChainCif, { chain: 'B', includeChain: true });
    expect(parsedB.residues).toHaveLength(1);
    expect(parsedB.residues[0]).toEqual({ residueIndex: 1, aminoAcid: 'G', plddt: 40, chain: 'B' });
  });
});
