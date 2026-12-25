package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Parser puro de legenda externa (25/12/2026, crash/bug no
 * projetor com desenho legendado). Antes: regex unica sobre o
 * arquivo inteiro (arquivo grande/sem linha em branco travava
 * ou estourava memoria no aparelho fraco), fracao de segundo
 * sem escala (",5" virava 5ms), VTT sem hora nao casava, cue
 * com configuracao nao casava e so UTF-8/1252 existiam.
 * Agora: leitura linear com teto de cues, SRT + WebVTT + ASS,
 * tempos com/sem hora, fracao escalada, BOM/UTF-16/1252 e
 * busca binaria da cue atual. Sem Android: testavel.
 */
final class SubtitleCore {
    private SubtitleCore() {}

    static final int MAX_CUES = 20000;
    static final int MAX_TEXT = 500;

    static final class Cue {
        long start, end;
        String text = "";
        Cue(long s, long e, String t) { start = s; end = e; text = t; }
    }

    /** Tempo SRT/VTT/ASS -> ms, ou -1. Fracao escala pra ms. */
    static long parseTime(String raw) {
        if (raw == null) return -1;
        String s = raw.trim();
        // ASS usa H:MM:SS.cc (centesimos); SRT/VTT ,mmm ou .mmm
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("(?:(\\d+):)?(\\d{1,3}):(\\d{2})(?:[,.](\\d{1,3}))?")
            .matcher(s);
        if (!m.matches()) return -1;
        try {
            long h = m.group(1) == null ? 0
                : Long.parseLong(m.group(1));
            long min = Long.parseLong(m.group(2));
            long sec = Long.parseLong(m.group(3));
            if (min > 599 || sec > 59) return -1;
            String frac = m.group(4) == null ? "0" : m.group(4);
            long ms = Long.parseLong((frac + "000").substring(0, 3));
            return ((h * 60 + min) * 60 + sec) * 1000 + ms;
        } catch (Exception e) { return -1; }
    }

    static String cleanText(String raw) {
        if (raw == null) return "";
        String x = raw.replace("\\N", "\n").replace("\\n", "\n")
            .replace("\\h", " ");
        x = x.replaceAll("\\{[^}]*\\}", ""); // override ASS
        x = x.replaceAll("<[^>]+>", "");     // <i>, <font>, timestamps VTT
        x = x.replace("&nbsp;", " ").replace("&amp;", "&")
            .replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&#39;", "'");
        StringBuilder out = new StringBuilder();
        int lines = 0;
        for (String line : x.split("\n")) {
            String t = line.trim().replaceAll("\\s+", " ");
            if (t.isEmpty()) continue;
            if (lines >= 4) break;
            if (out.length() > 0) out.append('\n');
            out.append(t);
            lines++;
        }
        String s = out.toString();
        return s.length() > MAX_TEXT
            ? s.substring(0, MAX_TEXT) : s;
    }

    private static void addCue(List<Cue> out, long start,
            long end, String text) {
        if (out.size() >= MAX_CUES || start < 0) return;
        String clean = cleanText(text);
        if (clean.isEmpty()) return;
        if (end <= start) end = start + 2000;
        if (end - start > 30000) end = start + 30000;
        out.add(new Cue(start, end, clean));
    }

    /** SRT/WebVTT/ASS -> cues ordenadas, sem duplicar seguidas. */
    static List<Cue> parse(String raw) {
        List<Cue> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return out;
        String text = raw.replace("\r\n", "\n").replace('\r', '\n');
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        String[] lines = text.split("\n", -1);
        boolean ass = text.contains("[Events]")
            || text.toLowerCase(Locale.ROOT).contains("dialogue:");
        if (ass) {
            for (String line : lines) {
                if (out.size() >= MAX_CUES) break;
                String t = line.trim();
                if (!t.toLowerCase(Locale.ROOT)
                        .startsWith("dialogue:"))
                    continue;
                // Dialogue: Layer,Start,End,Style,Name,ML,MR,MV,Effect,Text
                String[] parts = t.substring(9).split(",", 10);
                if (parts.length < 10) continue;
                addCue(out, parseTime(parts[1]),
                    parseTime(parts[2]), parts[9]);
            }
        } else {
            long start = -1, end = -1;
            StringBuilder body = new StringBuilder();
            boolean skippingBlock = false;
            for (int i = 0; i <= lines.length; i++) {
                String line = i < lines.length ? lines[i] : "";
                String t = line.trim();
                int arrow = t.indexOf("-->");
                if (arrow > 0) {
                    if (start >= 0)
                        addCue(out, start, end, body.toString());
                    body.setLength(0);
                    skippingBlock = false;
                    String[] sides = t.split("-->", 2);
                    start = parseTime(sides[0]);
                    // Fim pode trazer configuracao VTT (align:..)
                    String endRaw = sides.length > 1
                        ? sides[1].trim().split("\\s+")[0] : "";
                    end = parseTime(endRaw);
                    if (start < 0) { start = -1; end = -1; }
                    continue;
                }
                if (t.isEmpty()) {
                    if (start >= 0)
                        addCue(out, start, end, body.toString());
                    start = -1; end = -1; body.setLength(0);
                    skippingBlock = false;
                    continue;
                }
                if (start < 0) {
                    String up = t.toUpperCase(Locale.ROOT);
                    if (up.startsWith("WEBVTT") || up.equals("NOTE")
                            || up.startsWith("NOTE ")
                            || up.equals("STYLE")
                            || up.equals("REGION"))
                        skippingBlock = true;
                    continue; // numero/identificador/metadado
                }
                if (skippingBlock) continue;
                if (body.length() > 0) body.append('\n');
                body.append(line);
                if (body.length() > MAX_TEXT * 2) {
                    addCue(out, start, end, body.toString());
                    start = -1; end = -1; body.setLength(0);
                }
            }
        }
        Collections.sort(out, new Comparator<Cue>() {
            public int compare(Cue a, Cue b) {
                return Long.compare(a.start, b.start);
            }});
        List<Cue> dedup = new ArrayList<>();
        for (Cue c : out) {
            if (!dedup.isEmpty()) {
                Cue last = dedup.get(dedup.size() - 1);
                if (last.start == c.start && last.text.equals(c.text))
                    continue;
            }
            dedup.add(c);
        }
        return dedup;
    }

    /** Bytes -> texto: BOM manda; declarado ajuda; 1252 salva. */
    static String decode(byte[] data, String declared) {
        if (data == null || data.length == 0) return "";
        try {
            if (data.length >= 3 && (data[0] & 0xFF) == 0xEF
                    && (data[1] & 0xFF) == 0xBB
                    && (data[2] & 0xFF) == 0xBF)
                return new String(data, 3, data.length - 3, "UTF-8");
            if (data.length >= 2 && (data[0] & 0xFF) == 0xFF
                    && (data[1] & 0xFF) == 0xFE)
                return new String(data, "UTF-16LE");
            if (data.length >= 2 && (data[0] & 0xFF) == 0xFE
                    && (data[1] & 0xFF) == 0xFF)
                return new String(data, "UTF-16BE");
            String want = declared == null ? ""
                : declared.trim().toUpperCase(Locale.ROOT);
            String charset = "UTF-8";
            if (want.contains("1252") || want.contains("8859")
                    || want.contains("LATIN") || want.contains("ANSI"))
                charset = "windows-1252";
            else if (want.contains("UTF-16")) charset = "UTF-16";
            else if (want.contains("1250")) charset = "windows-1250";
            else if (want.contains("1251")) charset = "windows-1251";
            String s = new String(data, Charset.forName(charset));
            if ("UTF-8".equals(charset) && replacementRatio(s) > 0.01) {
                String alt = new String(data,
                    Charset.forName("windows-1252"));
                if (replacementRatio(alt) < replacementRatio(s))
                    return alt;
            }
            return s;
        } catch (Exception e) {
            try { return new String(data, "windows-1252"); }
            catch (Exception ignored) { return ""; }
        }
    }

    private static double replacementRatio(String s) {
        if (s == null || s.isEmpty()) return 0;
        int bad = 0;
        for (int i = 0; i < s.length(); i++)
            if (s.charAt(i) == '\uFFFD') bad++;
        return (double) bad / s.length();
    }

    /** Texto da cue em posMs (sobrepostas juntam), busca binaria. */
    static String cueAt(List<Cue> cues, long posMs) {
        if (cues == null || cues.isEmpty() || posMs < 0) return "";
        int lo = 0, hi = cues.size() - 1, idx = -1;
        while (lo <= hi) {
            int mid = (lo + hi) / 2;
            if (cues.get(mid).start <= posMs) {
                idx = mid; lo = mid + 1;
            } else hi = mid - 1;
        }
        if (idx < 0) return "";
        StringBuilder out = new StringBuilder();
        // Volta um pouco pra pegar sobreposta que comecou antes.
        for (int i = Math.max(0, idx - 3); i <= idx; i++) {
            Cue c = cues.get(i);
            if (posMs >= c.start && posMs <= c.end
                    && out.indexOf(c.text) < 0) {
                if (out.length() > 0) out.append('\n');
                out.append(c.text);
            }
        }
        return out.toString();
    }
}
