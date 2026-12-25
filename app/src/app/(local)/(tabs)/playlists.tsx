import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Playlist, PlaylistEntry, Track } from '@/core/types';
import { hitSlop } from '@/ui/tokens';
import { useNotices, useReducedMotion, useTheme } from '@/ui';
import { LIST_MAX_WIDTH } from '@/ui/components/screen';
import { NamePrompt } from '@/ui/components/name-prompt';
import { Artwork } from '@/ui/components/artwork';
import { useServices } from '@/services/services-context';
import { useFirePlayerCommand } from '@/features/player/hooks';

export default function PlaylistsScreen() {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const notices = useNotices();
  const { library, player, playlists } = useServices();
  const fire = useFirePlayerCommand();
  const [items, setItems] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [prompting, setPrompting] = useState(false);
  const [renaming, setRenaming] = useState<Playlist | null>(null);
  const [managing, setManaging] = useState<Playlist | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Playlist | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [managedEntries, setManagedEntries] = useState<PlaylistEntry[]>([]);
  const [managedTracks, setManagedTracks] = useState<Map<string, Track>>(new Map());
  const [manageLoading, setManageLoading] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    let generation = 0;
    const refresh = () => {
      const currentGeneration = ++generation;
      playlists
        .list()
        .then((nextItems) => {
          if (!stale && generation === currentGeneration) {
            setItems(nextItems);
            setLoadError(false);
          }
        })
        .catch(() => {
          if (!stale && generation === currentGeneration) setLoadError(true);
        })
        .finally(() => {
          if (!stale && generation === currentGeneration) setLoading(false);
        });
    };
    refresh();
    const unsubscribe = playlists.subscribe((change) => {
      if (change.scope === 'all' || change.scope === 'playlists') refresh();
    });
    return () => {
      stale = true;
      generation += 1;
      unsubscribe();
    };
  }, [playlists, retryNonce]);

  useEffect(() => {
    if (!managing) return;
    let stale = false;
    let generation = 0;
    const refresh = async () => {
      const currentGeneration = ++generation;
      setManageLoading(true);
      try {
        const detail = await playlists.get(managing.id);
        if (!detail) throw new Error('Playlist no longer exists.');
        const tracks = await library.getTracksByIds(detail.entries.map((entry) => entry.trackId));
        if (!stale && generation === currentGeneration) {
          setManagedEntries(detail.entries);
          setManagedTracks(new Map(tracks.map((track) => [track.id, track])));
          setManageError(null);
        }
      } catch (error) {
        if (!stale && generation === currentGeneration) {
          setManageError(error instanceof Error ? error.message : 'Could not load playlist.');
        }
      } finally {
        if (!stale && generation === currentGeneration) setManageLoading(false);
      }
    };
    void refresh();
    const unsubscribe = playlists.subscribe((change) => {
      if (change.scope === 'playlists' && (change.playlistId === null || change.playlistId === managing.id)) {
        void refresh();
      }
    });
    return () => {
      stale = true;
      generation += 1;
      unsubscribe();
    };
  }, [library, managing, playlists]);

  const createPlaylist = async (name: string) => {
    setPrompting(false);
    try {
      const created = await playlists.create(name);
      notices.success(`Created "${created.name}".`);
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not create playlist.');
    }
  };

  const playPlaylist = async (playlist: Playlist) => {
    try {
      const detail = await playlists.get(playlist.id);
      if (!detail || detail.entries.length === 0) {
        notices.info(`"${playlist.name}" is empty.`);
        return;
      }
      fire(
        player.loadQueue(
          {
            entries: detail.entries.map((entry) => ({
              queueEntryId: entry.id,
              trackId: entry.trackId,
            })),
            currentIndex: 0,
            shuffle: false,
            repeat: 'off',
            unshuffledEntryIds: null,
          },
          { autoplay: true },
        ),
      );
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not open playlist.');
    }
  };

  const renamePlaylist = async (name: string) => {
    const playlist = renaming;
    setRenaming(null);
    const normalizedName = name.trim().replace(/\s+/g, ' ');
    if (!playlist || normalizedName === playlist.name) return;
    try {
      await playlists.rename(playlist.id, normalizedName);
      notices.success(`Renamed playlist to "${normalizedName}".`);
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not rename playlist.');
    }
  };

  const moveManagedEntry = async (entry: PlaylistEntry, toIndex: number) => {
    if (!managing) return;
    try {
      await playlists.moveEntry(managing.id, entry.id, toIndex);
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not reorder playlist.');
    }
  };

  const removeManagedEntry = async (entry: PlaylistEntry) => {
    if (!managing) return;
    try {
      await playlists.removeEntry(managing.id, entry.id);
      notices.info('Removed from playlist. The audio file was not deleted.');
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not update playlist.');
    }
  };

  const deletePlaylist = async () => {
    const playlist = deleteCandidate;
    if (!playlist || deleting) return;
    setDeleting(true);
    try {
      await playlists.remove(playlist.id);
      setDeleteCandidate(null);
      notices.info(`Deleted "${playlist.name}". Audio files were not deleted.`);
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not delete playlist.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{
          paddingTop: insets.top + theme.space.x3l,
          paddingHorizontal: theme.space.md,
          paddingBottom: theme.space.x5l,
          width: '100%',
          maxWidth: LIST_MAX_WIDTH,
          alignSelf: 'center',
        }}
        ListHeaderComponent={
          <View
            style={[
              styles.titleRow,
              { paddingHorizontal: theme.space.xs, marginBottom: theme.space.lg },
            ]}>
            <Text
              accessibilityRole="header"
              style={[theme.type.display, { color: theme.colors.text }]}>
              Playlists
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New playlist"
              hitSlop={hitSlop}
              onPress={() => setPrompting(true)}
              style={({ pressed }) => [
                styles.newButton,
                {
                  backgroundColor: pressed ? theme.colors.accentPressed : theme.colors.accent,
                  borderRadius: theme.radius.pill,
                  borderCurve: 'continuous',
                  paddingHorizontal: theme.space.xl,
                },
              ]}>
              <Ionicons name="add" size={18} color={theme.colors.onAccent} />
              <Text style={[theme.type.subStrong, { color: theme.colors.onAccent }]}>
                New playlist
              </Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          loading ? null : (
            <View style={{ alignItems: 'center', gap: theme.space.md }}>
              <Text
                accessibilityLiveRegion="polite"
                style={[
                  theme.type.sub,
                  {
                    color: loadError ? theme.colors.danger : theme.colors.textSecondary,
                    textAlign: 'center',
                    marginTop: theme.space.x3l,
                    paddingHorizontal: theme.space.xl,
                  },
                ]}>
                {loadError
                  ? 'Could not load playlists.'
                  : 'No playlists yet. Create one, then add tracks from Now Playing.'}
              </Text>
              {loadError ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setLoading(true);
                    setLoadError(false);
                    setRetryNonce((value) => value + 1);
                  }}
                  style={{ padding: theme.space.md }}>
                  <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>
                    Try again
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        renderItem={({ item }) => (
          <PlaylistRow
            theme={theme}
            playlist={item}
            onPress={() => playPlaylist(item)}
            onRename={() => setRenaming(item)}
            onManage={() => setManaging(item)}
          />
        )}
      />
      <Modal
        visible={managing !== null}
        transparent
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => setManaging(null)}>
        <View
          accessibilityViewIsModal
          style={[styles.manageScrim, { backgroundColor: theme.colors.scrim }]}>
          <View
            style={[
              styles.manageCard,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                borderCurve: 'continuous',
                padding: theme.space.xl,
              },
            ]}>
            <Text numberOfLines={1} style={[theme.type.heading, { color: theme.colors.text }]}>
              {managing?.name ?? 'Playlist'}
            </Text>
            <View style={styles.manageActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const playlist = managing;
                  setManaging(null);
                  if (playlist) void playPlaylist(playlist);
                }}
                style={{ padding: theme.space.sm }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Play</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const playlist = managing;
                  setManaging(null);
                  setRenaming(playlist);
                }}
                style={{ padding: theme.space.sm }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Rename</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const playlist = managing;
                  setManaging(null);
                  setDeleteCandidate(playlist);
                }}
                style={{ padding: theme.space.sm }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.danger }]}>Delete</Text>
              </Pressable>
            </View>
            <FlatList
              data={managedEntries}
              keyExtractor={(entry) => entry.id}
              style={styles.manageList}
              ListEmptyComponent={
                manageLoading ? (
                  <ActivityIndicator
                    accessibilityLabel="Loading playlist"
                    color={theme.colors.textSecondary}
                    style={{ marginVertical: theme.space.xl }}
                  />
                ) : (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[
                      theme.type.sub,
                      {
                        color: manageError ? theme.colors.danger : theme.colors.textSecondary,
                        textAlign: 'center',
                        marginVertical: theme.space.xl,
                      },
                    ]}>
                    {manageError ?? 'This playlist is empty.'}
                  </Text>
                )
              }
              renderItem={({ item, index }) => {
                const entryTrack = managedTracks.get(item.trackId);
                return (
                  <View style={[styles.entryRow, { paddingVertical: theme.space.xs }]}>
                    <Artwork
                      uri={entryTrack?.artworkUri}
                      recyclingKey={item.id}
                      size={42}
                      borderRadius={theme.radius.xs}
                    />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[theme.type.subStrong, { color: theme.colors.text }]}>
                        {entryTrack?.title ?? 'Unknown track'}
                      </Text>
                      <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
                        {entryTrack?.artist ?? 'Unknown artist'}
                      </Text>
                    </View>
                    <EntryAction
                      theme={theme}
                      icon="arrow-up"
                      label={`Move ${entryTrack?.title ?? 'track'} up`}
                      disabled={index === 0}
                      onPress={() => moveManagedEntry(item, index - 1)}
                    />
                    <EntryAction
                      theme={theme}
                      icon="arrow-down"
                      label={`Move ${entryTrack?.title ?? 'track'} down`}
                      disabled={index === managedEntries.length - 1}
                      onPress={() => moveManagedEntry(item, index + 1)}
                    />
                    <EntryAction
                      theme={theme}
                      icon="close"
                      label={`Remove ${entryTrack?.title ?? 'track'} from playlist`}
                      onPress={() => removeManagedEntry(item)}
                    />
                  </View>
                );
              }}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setManaging(null)}
              style={{ alignSelf: 'flex-end', padding: theme.space.sm }}>
              <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal
        visible={deleteCandidate !== null}
        transparent
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => {
          if (!deleting) setDeleteCandidate(null);
        }}>
        <View
          accessibilityViewIsModal
          accessibilityLiveRegion="polite"
          style={[styles.manageScrim, { backgroundColor: theme.colors.scrim }]}>
          <View
            style={[
              styles.confirmCard,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                borderCurve: 'continuous',
                padding: theme.space.xl,
              },
            ]}>
            <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>
              Delete playlist?
            </Text>
            <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
              “{deleteCandidate?.name ?? 'Playlist'}” and its playlist entries will be removed. Your
              audio files stay on this device.
            </Text>
            <View style={[styles.manageActions, { justifyContent: 'flex-end' }]}>
              <Pressable
                accessibilityRole="button"
                disabled={deleting}
                onPress={() => setDeleteCandidate(null)}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space.md }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm delete playlist"
                accessibilityState={{ disabled: deleting }}
                disabled={deleting}
                onPress={() => void deletePlaylist()}
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: 'center',
                  borderColor: theme.colors.danger,
                  borderRadius: theme.radius.pill,
                  borderCurve: 'continuous',
                  borderWidth: 1,
                  opacity: deleting ? 0.6 : 1,
                  paddingHorizontal: theme.space.lg,
                  backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
                })}>
                <Text style={[theme.type.subStrong, { color: theme.colors.danger }]}>
                  {deleting ? 'Deleting…' : 'Delete playlist'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <NamePrompt
        visible={prompting}
        title="New playlist"
        placeholder="Playlist name"
        confirmLabel="Create"
        onSubmit={createPlaylist}
        onCancel={() => setPrompting(false)}
      />
      <NamePrompt
        key={renaming?.id ?? 'rename-playlist'}
        visible={renaming !== null}
        title="Rename playlist"
        placeholder="Playlist name"
        initialValue={renaming?.name ?? ''}
        confirmLabel="Save"
        onSubmit={renamePlaylist}
        onCancel={() => setRenaming(null)}
      />
    </View>
  );
}

function EntryAction({
  theme,
  icon,
  label,
  disabled,
  onPress,
}: {
  theme: ReturnType<typeof useTheme>;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={onPress}
      style={styles.entryAction}>
      <Ionicons
        name={icon}
        size={18}
        color={disabled ? theme.colors.textTertiary : theme.colors.textSecondary}
      />
    </Pressable>
  );
}

function PlaylistRow({
  theme,
  playlist,
  onPress,
  onRename,
  onManage,
}: {
  theme: ReturnType<typeof useTheme>;
  playlist: Playlist;
  onPress: () => void;
  onRename: () => void;
  onManage: () => void;
}) {
  return (
    <View style={[styles.row, { paddingVertical: theme.space.xs }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Play ${playlist.name}, ${playlist.entryCount} ${playlist.entryCount === 1 ? 'track' : 'tracks'}`}
        onPress={onPress}
        style={({ pressed }) => [
          styles.rowMain,
          {
            backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
            borderRadius: theme.radius.md,
            borderCurve: 'continuous',
            paddingVertical: theme.space.sm,
            paddingHorizontal: theme.space.sm,
          },
        ]}>
        <Artwork
          uri={playlist.artworkUri}
          recyclingKey={playlist.id}
          size={48}
          borderRadius={theme.radius.xs}
        />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[theme.type.bodyStrong, { color: theme.colors.text }]}>
            {playlist.name}
          </Text>
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            {playlist.entryCount} {playlist.entryCount === 1 ? 'track' : 'tracks'}
          </Text>
        </View>
        <Ionicons name="play" size={18} color={theme.colors.textTertiary} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Manage ${playlist.name}`}
        hitSlop={hitSlop}
        onPress={onManage}
        style={({ pressed }) => [
          styles.renameButton,
          { backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent' },
        ]}>
        <Ionicons name="list" size={19} color={theme.colors.textSecondary} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Rename ${playlist.name}`}
        hitSlop={hitSlop}
        onPress={onRename}
        style={({ pressed }) => [
          styles.renameButton,
          { backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent' },
        ]}>
        <Ionicons name="pencil" size={18} color={theme.colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  newButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  renameButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  manageScrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  manageCard: { width: '100%', maxWidth: 560, maxHeight: '80%', gap: 12 },
  confirmCard: { width: '100%', maxWidth: 440, gap: 16 },
  manageActions: { flexDirection: 'row', gap: 12 },
  manageList: { flexGrow: 0 },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  entryAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
