import { useEffect } from 'react';
import { omni } from '../services/onlineMusic/omni';
import { usePersonalFmModeStore } from '../stores/usePersonalFmModeStore';

// Load a provider's own FM choices once per mount; the adapter owns its network cache.
export function usePersonalFmCatalog(providerId: string) {
    const catalog = usePersonalFmModeStore(state => state.catalogs[providerId]);
    useEffect(() => {
        let current = true;
        const station = usePersonalFmModeStore.getState().providerSelections[providerId]?.station;
        void omni.getPersonalFmCatalog(providerId, station).then(value => {
            const modes = usePersonalFmModeStore.getState();
            if (current && modes.providerSelections[providerId]?.station === station) modes.setCatalog(providerId, value);
        }).catch(error => console.warn('[PersonalFm] Mode catalogue could not be read', error));
        return () => { current = false; };
    }, [providerId]);
    return catalog;
}
