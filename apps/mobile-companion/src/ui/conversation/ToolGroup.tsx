// UI ported from Clarklevis1995/dsh-mobile
//   androidApp/src/main/kotlin/com/clarklevis/dsh/android/ui/ConversationScreen.kt (MIT)
//
// A collapsed run of activity rows: one compact line ("3 steps") that opens into the individual
// tool pills on tap. Clarklevis folds a turn's tool traffic into a single expandable row instead of
// stacking a pill per call, which is what keeps the transcript readable next to agent prose.

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { HistoryMessage } from '../../core/history';
import type { Interpolate } from '../../../i18n';
import { useTheme } from '../theme';
import { ToolRow } from './ToolRow';
import { parseToolActivity, toolActivityLabel } from './tool-activity';

/** Spec 069: the verb/subject is parsed from the row's existing text, never invented. */
function activityFor(message: HistoryMessage, tr: Interpolate) {
  return parseToolActivity(message.text, tr, message.toolKind);
}

export function ToolGroup({ rows, tr }: { rows: HistoryMessage[]; tr: Interpolate }) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const { colors, type, space, radius, hit } = theme;

  // A single activity row is just a pill — an expand control for one item would be noise.
  if (rows.length === 1) {
    const only = rows[0];
    if (only === undefined) return null;
    const activity = activityFor(only, tr);
    return <ToolRow label={toolActivityLabel(activity)} text={activity.detail ?? activity.subject ?? ''} />;
  }

  if (!open) {
    const first = rows[0];
    const activity = first === undefined ? null : activityFor(first, tr);
    const label = activity === null ? tr('session.role.tool') : toolActivityLabel(activity);
    // Spec 069: say WHAT happened first; the row count is only a trailing secondary marker.
    const summary = rows.length > 1 ? `${label} · ${rows.length}` : label;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityState={{ expanded: false }}
        onPress={() => setOpen(true)}
        style={[
          styles.collapsed,
          {
            backgroundColor: colors.surface,
            borderRadius: radius.pill,
            paddingHorizontal: space.md,
            minWidth: hit,
            minHeight: hit,
            gap: space.xs,
          },
        ]}
      >
        <Text style={[type.captionSmall, { color: colors.textFaint }]}>⋯</Text>
        <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1}>{summary}</Text>
        <Text style={[type.caption, { color: colors.textFaint }]}>⌄</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ gap: space.xs }}>
      {rows.map((row) => {
        const activity = activityFor(row, tr);
        return <ToolRow key={row.id} label={toolActivityLabel(activity)} text={activity.detail ?? activity.subject ?? ''} />;
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('common.cancel')}
        accessibilityState={{ expanded: true }}
        onPress={() => setOpen(false)}
        style={{ minHeight: hit, justifyContent: 'center', paddingHorizontal: space.sm }}
      >
        <Text style={[type.caption, { color: colors.textMuted }]}>⌃</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  collapsed: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
});
