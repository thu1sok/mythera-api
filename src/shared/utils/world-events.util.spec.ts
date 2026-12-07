import { normalizeWorldEvents } from './world-events.util';

describe('normalizeWorldEvents', () => {
  it('filters blank titles, trims values, and ensures stable ids', () => {
    const result = normalizeWorldEvents([
      {
        title: '  Incendio del Bosque  ',
        descriptionHtml: '<p>El bosque quedó arrasado.</p>',
        occurredAt: '  Año 412  ',
        campaignId: 'camp-1',
        campaignTitle: '  Cenizas  ',
      },
      {
        title: '   ',
        descriptionHtml: '<p>Ignorar</p>',
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBeTruthy();
    expect(result[0].title).toBe('Incendio del Bosque');
    expect(result[0].occurredAt).toBe('Año 412');
    expect(result[0].campaignId).toBe('camp-1');
    expect(result[0].campaignTitle).toBe('Cenizas');
    expect(result[0].createdAt).toBeTruthy();
  });
});
