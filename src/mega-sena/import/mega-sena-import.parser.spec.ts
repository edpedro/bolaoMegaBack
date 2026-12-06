import {
  detectImportFormat,
  parseCsvImport,
  parseDate,
  parseImportPayload,
  parseJsonImport,
} from './mega-sena-import.parser';

describe('mega-sena import parser', () => {
  it('detecta o formato pelo nome, mimetype ou conteudo', () => {
    expect(detectImportFormat('concursos.json', undefined, '')).toBe('json');
    expect(detectImportFormat('concursos.CSV', undefined, '')).toBe('csv');
    expect(detectImportFormat(undefined, 'application/json', '')).toBe('json');
    expect(detectImportFormat(undefined, undefined, '  [{}]')).toBe('json');
    expect(detectImportFormat(undefined, undefined, 'a,b,c')).toBe('csv');
  });

  it('interpreta array JSON com aliases em portugues', () => {
    const result = parseJsonImport(
      JSON.stringify([
        {
          concurso: 2950,
          data: '2026-12-01',
          dezenas: ['05', '10', '23', '33', '42', '53'],
        },
      ]),
    );

    expect(result.errors).toEqual([]);
    expect(result.duplicates).toBe(0);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].contestNumber).toBe(2950);
    expect(result.records[0].drawDate.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(result.records[0].numbers).toEqual([5, 10, 23, 33, 42, 53]);
  });

  it('interpreta o objeto unico da API da Caixa', () => {
    const result = parseJsonImport(
      JSON.stringify({
        numero: '2951',
        dataApuracao: '03/12/2026',
        listaDezenas: ['01', '02', '03', '04', '05', '06'],
      }),
    );

    expect(result.records).toHaveLength(1);
    expect(result.records[0].contestNumber).toBe(2951);
    expect(result.records[0].drawDate.toISOString()).toBe(
      '2026-12-03T00:00:00.000Z',
    );
  });

  it('interpreta wrapper com propriedade contests', () => {
    const result = parseJsonImport(
      JSON.stringify({
        contests: [
          {
            contestNumber: 2952,
            drawDate: '2026-12-05',
            numbers: [10, 20, 30, 40, 50, 60],
          },
        ],
      }),
    );

    expect(result.records).toHaveLength(1);
    expect(result.records[0].contestNumber).toBe(2952);
  });

  it('deduplica concursos e reporta registros invalidos', () => {
    const result = parseJsonImport(
      JSON.stringify([
        {
          contestNumber: 1,
          drawDate: '2026-12-01',
          numbers: [1, 2, 3, 4, 5, 6],
        },
        {
          contestNumber: 1,
          drawDate: '2026-12-01',
          numbers: [1, 2, 3, 4, 5, 6],
        },
        {
          contestNumber: 2,
          drawDate: '2026-12-01',
          numbers: [1, 1, 2, 3, 4, 5],
        },
        {
          contestNumber: 3,
          drawDate: 'data-invalida',
          numbers: [1, 2, 3, 4, 5, 6],
        },
      ]),
    );

    expect(result.records).toHaveLength(1);
    expect(result.duplicates).toBe(1);
    expect(result.errors).toHaveLength(2);
  });

  it('interpreta CSV com cabecalho e separador ponto e virgula', () => {
    const csv = [
      'concurso;data;n1;n2;n3;n4;n5;n6',
      '2952;05/12/2026;10;20;30;40;50;60',
      '2952;05/12/2026;10;20;30;40;50;60',
      '2953;06/12/2026;01;01;02;03;04;05',
    ].join('\n');

    const result = parseCsvImport(csv);

    expect(result.records).toHaveLength(1);
    expect(result.records[0].contestNumber).toBe(2952);
    expect(result.records[0].numbers).toEqual([10, 20, 30, 40, 50, 60]);
    expect(result.duplicates).toBe(1);
    expect(result.errors).toHaveLength(1);
  });

  it('interpreta CSV com coluna unica de dezenas', () => {
    const csv = [
      'contestNumber,drawDate,numbers',
      '2954,2026-12-07,"1,2,3,4,5,6"',
    ].join('\n');

    const result = parseCsvImport(csv);

    expect(result.records).toHaveLength(1);
    expect(result.records[0].numbers).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('retorna erro para JSON invalido ou formato desconhecido', () => {
    expect(parseJsonImport('{invalido').errors[0]).toContain('JSON invalido');
    expect(parseJsonImport('"texto"').errors[0]).toContain(
      'Formato JSON nao reconhecido',
    );
  });

  it('usa deteccao automatica no payload', () => {
    const result = parseImportPayload(
      '[{"contestNumber":1,"drawDate":"2026-12-01","numbers":[1,2,3,4,5,6]}]',
    );
    expect(result.records).toHaveLength(1);
  });

  it('converte datas nos formatos brasileiro e ISO', () => {
    expect(parseDate('05/12/2026')?.toISOString()).toBe(
      '2026-12-05T00:00:00.000Z',
    );
    expect(parseDate('2026-12-05')?.toISOString()).toBe(
      '2026-12-05T00:00:00.000Z',
    );
    expect(parseDate('nao e data')).toBeNull();
  });
});
