/**
 * "New version" (web app only), once one has downloaded. The app switches only on Reload, so an update never
 * changes the page under the reader; Later hides it until the next version.
 */
import { useState, useSyncExternalStore } from 'react';
import { Button, Snackbar } from '@mui/material';
import { isUpdateReady, reloadToUpdate, subscribeUpdateReady } from '@/services/appUpdate';

export function UpdateBanner() {
  const ready = useSyncExternalStore(subscribeUpdateReady, isUpdateReady);
  const [later, setLater] = useState(false);
  return (
    <Snackbar open={ready && !later} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ mb: 'env(safe-area-inset-bottom)' }} message="New version"
      action={<>
        <Button color="inherit" size="small" onClick={() => setLater(true)}>Later</Button>
        <Button color="secondary" size="small" onClick={reloadToUpdate}>Reload</Button>
      </>} />
  );
}
