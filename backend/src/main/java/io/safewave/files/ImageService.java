package io.safewave.files;

import io.safewave.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.UUID;

/**
 * Accepts only real JPEG/PNG images (checked by magic bytes, not by the client's content type),
 * guards against decompression bombs, and re-encodes to a fresh JPEG. Re-encoding drops every
 * metadata block, including EXIF GPS coordinates.
 */
@Service
public class ImageService {
    private static final int MAX_BYTES = 5 * 1024 * 1024;
    private static final int MAX_SOURCE_PIXELS = 40_000_000;
    private static final int MAX_EDGE = 1600;

    private final StoredFileRepository files;

    public ImageService(StoredFileRepository files) { this.files = files; }

    @Transactional
    public StoredFile store(MultipartFile upload, UUID ownerId) {
        if (upload == null || upload.isEmpty()) throw ApiException.badRequest("The image is empty");
        if (upload.getSize() > MAX_BYTES) throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large", "The image is too large (max 5 MB)");
        try {
            byte[] source = upload.getBytes();
            if (!isJpeg(source) && !isPng(source)) {
                throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "unsupported_image", "Please upload a JPEG or PNG image");
            }
            BufferedImage image = decodeSafely(source);
            byte[] jpeg = encodeJpeg(scale(image));
            StoredFile f = new StoredFile();
            f.setOwnerId(ownerId);
            f.setContentType("image/jpeg");
            f.setSizeBytes(jpeg.length);
            f.setSha256(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(jpeg)));
            f.setData(jpeg);
            return files.save(f);
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_image", "The image could not be processed");
        }
    }

    private static BufferedImage decodeSafely(byte[] source) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(source))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_image", "The image could not be read");
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                long pixels = (long) reader.getWidth(0) * reader.getHeight(0);
                if (pixels > MAX_SOURCE_PIXELS) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_image", "The image resolution is too high");
                }
                return reader.read(0);
            } finally {
                reader.dispose();
            }
        }
    }

    private static BufferedImage scale(BufferedImage src) {
        int w = src.getWidth(), h = src.getHeight();
        double factor = Math.min(1.0, (double) MAX_EDGE / Math.max(w, h));
        int tw = Math.max(1, (int) Math.round(w * factor)), th = Math.max(1, (int) Math.round(h * factor));
        BufferedImage out = new BufferedImage(tw, th, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.setColor(Color.BLACK);
        g.fillRect(0, 0, tw, th);
        g.drawImage(src, 0, 0, tw, th, null);
        g.dispose();
        return out;
    }

    private static byte[] encodeJpeg(BufferedImage img) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bos)) {
            writer.setOutput(out);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(0.82f);
            writer.write(null, new IIOImage(img, null, null), param);
        } finally {
            writer.dispose();
        }
        return bos.toByteArray();
    }

    private static boolean isJpeg(byte[] b) {
        return b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF;
    }

    private static boolean isPng(byte[] b) {
        return b.length > 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G';
    }
}
