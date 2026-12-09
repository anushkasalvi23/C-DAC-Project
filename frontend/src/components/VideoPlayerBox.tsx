import React from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";

interface VideoPlayerBoxProps {
  videoUrl: string;
  title?: string;
}

export const VideoPlayerBox: React.FC<VideoPlayerBoxProps> = ({ videoUrl, title }) => {
  if (Platform.OS === "web") {
    return (
      <View style={styles.container}>
        {title ? <Text style={styles.caption}>{title}</Text> : null}
        <View style={styles.webVideoWrap}>
          <video
            key={videoUrl}
            src={videoUrl}
            controls
            autoPlay
            playsInline
            style={{
              width: "100%",
              maxHeight: 460,
              borderRadius: 10,
              backgroundColor: "#05070b",
              display: "block",
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.nativeCard}>
      <Text style={styles.nativeTitle}>Annotated Video Ready</Text>
      <Text style={styles.nativeUrl} numberOfLines={2}>
        {videoUrl}
      </Text>
      <Pressable style={styles.openBtn} onPress={() => Linking.openURL(videoUrl)}>
        <Text style={styles.openBtnText}>Open Bounded Box Video</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: "100%",
  },
  caption: {
    color: "#94a3b8",
    fontSize: 12,
    marginBottom: 8,
  },
  webVideoWrap: {
    width: "100%",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#263042",
    backgroundColor: "#05070b",
  },
  nativeCard: {
    backgroundColor: "#0f172a",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#263042",
    alignItems: "center",
    gap: 10,
  },
  nativeTitle: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "600",
  },
  nativeUrl: {
    color: "#94a3b8",
    fontSize: 12,
    textAlign: "center",
  },
  openBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  openBtnText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 13,
  },
});
