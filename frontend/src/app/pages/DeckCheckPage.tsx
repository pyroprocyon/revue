import { httpDeckChecks } from '../../features/catalog/infrastructure/httpDeckChecks';
import { DeckCheckPage as CatalogDeckCheckPage } from '../../features/catalog/presentation/DeckCheckPage';

export function DeckCheckPage() {
  return <CatalogDeckCheckPage checks={httpDeckChecks} />;
}
