import { Link } from 'react-router';
import { HOW_IT_WORKS_PATH } from '../../../shared/navigation/paths';
import { textLink } from '../../../shared/ui/buttonStyles';

export function HowItWorksTextLink() {
  return (
    <Link to={HOW_IT_WORKS_PATH} className={textLink}>
      See how it works
    </Link>
  );
}
