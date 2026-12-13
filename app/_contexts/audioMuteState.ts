export function isAllAudioMuted(musicMuted: boolean, sfxMuted: boolean): boolean {
    return musicMuted && sfxMuted;
}

export function toggleAllAudioMute(
    musicMuted: boolean,
    sfxMuted: boolean
): { musicMuted: boolean; sfxMuted: boolean } {
    const shouldMute = !isAllAudioMuted(musicMuted, sfxMuted);
    return { musicMuted: shouldMute, sfxMuted: shouldMute };
}
