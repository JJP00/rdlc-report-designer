import type { ProjectionDto } from '@rdlc-designer/contracts';

export function reportPropertiesSignature(projection: ProjectionDto): string {
  const { page } = projection;
  return JSON.stringify([
    page.width,
    page.height,
    page.margins,
    page.header.present,
    page.header.height,
    page.header.printOnFirstPage,
    page.header.printOnLastPage,
    page.footer.present,
    page.footer.height,
    page.footer.printOnFirstPage,
    page.footer.printOnLastPage,
    page.body.width,
    page.body.height,
  ]);
}
