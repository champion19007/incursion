/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { AxiosRequestConfig } from "axios";
import axios from "axios";
import { API_BASE_URL } from "@incursion/constants";
import { getFileMetaDataForUpload, generateFileUploadPayload } from "@incursion/services";
import type { TIssueAttachment, TIssueAttachmentUploadResponse, TIssueServiceType } from "@incursion/types";
import { EIssueServiceType } from "@incursion/types";
// services
import { isEdgeBackend } from "@/edge/config";
import { APIService } from "@/services/api.service";
import { edgeUploadErrorMessage } from "@/services/file.service";
import { FileUploadService } from "@/services/file-upload.service";

const IMAGE_FILE_NAME = /\.(png|jpe?g|gif|webp|bmp|svg|ico|heic|heif|avif|tiff?)$/i;

export class IssueAttachmentService extends APIService {
  private fileUploadService: FileUploadService;
  private serviceType: TIssueServiceType;

  constructor(serviceType: TIssueServiceType = EIssueServiceType.ISSUES) {
    super(API_BASE_URL);
    // upload service
    this.fileUploadService = new FileUploadService();
    this.serviceType = serviceType;
  }

  private async updateIssueAttachmentUploadStatus(
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    attachmentId: string
  ): Promise<void> {
    return this.patch(
      `/api/assets/v2/workspaces/${workspaceSlug}/projects/${projectId}/${this.serviceType}/${issueId}/attachments/${attachmentId}/`
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async uploadIssueAttachment(
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    file: File,
    uploadProgressHandler?: AxiosRequestConfig["onUploadProgress"]
  ): Promise<TIssueAttachment> {
    // Images are not attachments here (the server refuses them too); say so before uploading.
    if (/^image\//i.test(file.type) || IMAGE_FILE_NAME.test(file.name))
      throw { error: "Images can't be attached. Attach a document or other file instead." };
    const fileMetaData = await getFileMetaDataForUpload(file);
    if (isEdgeBackend) {
      // Edge: the file goes to the app's own server (same origin, so storage needs no CORS rule),
      // which stores it and answers with its key; the attachment record is then made with it.
      const stored = await axios
        .put<{ key: string }>(`/api/workspaces/${workspaceSlug}/files/upload`, file, {
          params: { name: fileMetaData.name },
          headers: { "content-type": fileMetaData.type || "application/octet-stream" },
          withCredentials: true,
          onUploadProgress: uploadProgressHandler,
        })
        .catch((error: unknown) => {
          // A workspace past its storage cap, for one, says so instead of a generic failure.
          throw { error: edgeUploadErrorMessage(error) };
        });
      return this.post(
        `/api/assets/v2/workspaces/${workspaceSlug}/projects/${projectId}/${this.serviceType}/${issueId}/attachments/`,
        { ...fileMetaData, file_key: stored.data.key }
      )
        .then((response) => response?.data)
        .catch((error) => {
          throw error?.response?.data;
        });
    }
    return this.post(
      `/api/assets/v2/workspaces/${workspaceSlug}/projects/${projectId}/${this.serviceType}/${issueId}/attachments/`,
      fileMetaData
    )
      .then(async (response) => {
        const signedURLResponse: TIssueAttachmentUploadResponse = response?.data;
        const fileUploadPayload = generateFileUploadPayload(signedURLResponse, file);
        await this.fileUploadService.uploadFile(
          signedURLResponse.upload_data.url,
          fileUploadPayload,
          uploadProgressHandler
        );
        await this.updateIssueAttachmentUploadStatus(workspaceSlug, projectId, issueId, signedURLResponse.asset_id);
        return signedURLResponse.attachment;
      })
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getIssueAttachments(workspaceSlug: string, projectId: string, issueId: string): Promise<TIssueAttachment[]> {
    return this.get(
      `/api/assets/v2/workspaces/${workspaceSlug}/projects/${projectId}/${this.serviceType}/${issueId}/attachments/`
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async deleteIssueAttachment(
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    assetId: string
  ): Promise<TIssueAttachment> {
    return this.delete(
      `/api/assets/v2/workspaces/${workspaceSlug}/projects/${projectId}/${this.serviceType}/${issueId}/attachments/${assetId}/`
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
