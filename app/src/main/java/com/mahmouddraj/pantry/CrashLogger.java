package com.mahmouddraj.pantry;

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/** A small on-phone log, shared only when the user asks. Also records crashes. */
class CrashLogger implements Thread.UncaughtExceptionHandler {
    private static final int KEEP = 40000;
    private final Context context;
    private final Thread.UncaughtExceptionHandler next;

    CrashLogger(Context context, Thread.UncaughtExceptionHandler next) {
        this.context = context;
        this.next = next;
    }

    @Override
    public void uncaughtException(Thread thread, Throwable error) {
        write(context, "crash: " + Log.getStackTraceString(error));
        if (next != null) next.uncaughtException(thread, error);
    }

    static File file(Context context) {
        return new File(context.getFilesDir(), "log.txt");
    }

    static synchronized String read(Context context) {
        try {
            String text = new String(Files.readAllBytes(file(context).toPath()), StandardCharsets.UTF_8);
            return text.length() > KEEP ? text.substring(text.length() - KEEP) : text;
        } catch (IOException e) {
            return "";
        }
    }

    static synchronized void write(Context context, String line) {
        try {
            // Start again from the recent half once the log gets long.
            if (file(context).length() > 2 * KEEP) {
                String recent = read(context);
                try (Writer out = new FileWriter(file(context))) {
                    out.write(recent);
                }
            }
            try (Writer out = new FileWriter(file(context), true)) {
                out.write(LocalDateTime.now().format(DateTimeFormatter.ofPattern("d MMM HH:mm:ss "))
                        + (line.length() > 4000 ? line.substring(0, 4000) : line) + "\n");
            }
        } catch (IOException ignored) {
            // Logging must never break the app.
        }
    }
}
