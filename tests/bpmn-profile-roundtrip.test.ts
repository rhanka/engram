import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOMParser, type Element as XmlElement } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { SCALAR_TYPES, type FlattenedSlot } from "../src/bpmn-profile/descriptor.js";
import { deepFreeze } from "../src/bpmn-profile/freeze.js";
import { lowerToSemanticXml } from "../src/bpmn-profile/lower.js";
import {
  BpmnLoweringError,
  getLowerTables,
  lowerFirst,
  type BpmnLowerTables,
} from "../src/bpmn-profile/lower-tables.js";
import { BPMN_XML_NAMESPACE, normalizeXmlTree } from "../src/bpmn-profile/nx.js";
import { OMG_BPMN_VENDOR_DIR } from "../src/bpmn-profile/pins.js";
import { getTreeIndex } from "../src/bpmn-profile/tree-index.js";
import { validateBpmnTree } from "../src/bpmn-profile/tree-normal-form.js";
import { isContainmentSlot, isPlainObject, type BpmnTreeIndex } from "../src/bpmn-profile/tree-types.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";

const AS_IS_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (as-is)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest",
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier",
        },
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder",
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation",
        },
      ],
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Current state: paper request form, approval by the line " +
            "manager, manual re-keying of the approved request by purchasing.",
          "textFormat": "text/plain",
        },
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_FillForm",
                "Event_Rejected",
              ],
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "Task_ReviewRequest",
                "Gateway_Approved",
              ],
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Purchasing",
              "name": "Purchasing",
              "flowNodeRef": [
                "Task_RekeyOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Event_OrderPlaced",
              ],
            },
          ],
        },
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_FillForm",
          ],
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_FillForm",
          "name": "Fill in paper request form",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_FillForm",
          ],
          "outgoing": [
            "Flow_FillForm_Review",
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request",
            },
          ],
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_ReviewRequest",
          "name": "Review request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_FillForm_Review",
          ],
          "outgoing": [
            "Flow_Review_Approved",
          ],
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Review_Approved",
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No",
          ],
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_RekeyOrder",
          "name": "Re-key request into purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Approved_Yes",
          ],
          "outgoing": [
            "Flow_Rekey_SendOrder",
          ],
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_Rekey_SendOrder",
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation",
          ],
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation",
          ],
          "outgoing": [
            "Flow_Confirmation_Placed",
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation",
            },
          ],
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Confirmation_Placed",
          ],
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No",
          ],
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false,
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Paper request form",
          "dataObjectRef": "DataObject_Request",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_FillForm",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_FillForm",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_FillForm_Review",
          "sourceRef": "Task_FillForm",
          "targetRef": "Task_ReviewRequest",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Review_Approved",
          "sourceRef": "Task_ReviewRequest",
          "targetRef": "Gateway_Approved",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Task_RekeyOrder",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request",
          },
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Rekey_SendOrder",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "Task_SendOrder",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Placed",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Event_OrderPlaced",
        },
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Rekey",
          "text": "Manual re-keying: the approved request is typed again into the ordering tool.",
          "textFormat": "text/plain",
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Rekey",
          "associationDirection": "None",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "TextAnnotation_Rekey",
        },
      ],
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order",
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation",
    },
  ],
});

const TO_BE_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (to-be)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest",
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier",
        },
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder",
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation",
        },
      ],
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Target state: request submitted in a portal, rule-based " +
            "approval routing, automatic creation and dispatch of the purchase order.",
          "textFormat": "text/plain",
        },
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_SubmitRequest",
                "Event_Rejected",
              ],
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "SubProcess_Approval",
                "Event_ApprovalOverdue",
                "Gateway_Approved",
              ],
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_System",
              "name": "Procurement system",
              "flowNodeRef": [
                "Task_DetermineRoute",
                "Gateway_NeedsApproval",
                "Task_SendReminder",
                "Event_ReminderSent",
                "Gateway_ApprovalMerge",
                "Gateway_Split",
                "Task_CreateOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Task_NotifyRequester",
                "Gateway_Join",
                "Event_OrderPlaced",
              ],
            },
          ],
        },
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_Submit",
          ],
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_SubmitRequest",
          "name": "Submit request in portal",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_Submit",
          ],
          "outgoing": [
            "Flow_Submit_Route",
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request",
            },
          ],
        },
        {
          "$type": "bpmn:BusinessRuleTask",
          "id": "Task_DetermineRoute",
          "name": "Determine approval route",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Submit_Route",
          ],
          "outgoing": [
            "Flow_Route_NeedsApproval",
          ],
          "ioSpecification": {
            "$type": "bpmn:InputOutputSpecification",
            "id": "IoSpecification_DetermineRoute",
            "dataInputs": [
              {
                "$type": "bpmn:DataInput",
                "id": "DataInput_Request",
                "name": "Purchase request",
                "isCollection": false,
              },
            ],
            "inputSets": [
              {
                "$type": "bpmn:InputSet",
                "id": "InputSet_DetermineRoute",
                "dataInputRefs": [
                  "DataInput_Request",
                ],
              },
            ],
            "outputSets": [
              {
                "$type": "bpmn:OutputSet",
                "id": "OutputSet_DetermineRoute",
              },
            ],
          },
          "dataInputAssociations": [
            {
              "$type": "bpmn:DataInputAssociation",
              "id": "DataInputAssociation_Request",
              "sourceRef": [
                "DataObjectReference_Request",
              ],
              "targetRef": "DataInput_Request",
            },
          ],
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_NeedsApproval",
          "name": "Approval required?",
          "gatewayDirection": "Diverging",
          "default": "Flow_NeedsApproval_No",
          "incoming": [
            "Flow_Route_NeedsApproval",
          ],
          "outgoing": [
            "Flow_NeedsApproval_Yes",
            "Flow_NeedsApproval_No",
          ],
        },
        {
          "$type": "bpmn:SubProcess",
          "id": "SubProcess_Approval",
          "name": "Approve request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "triggeredByEvent": false,
          "incoming": [
            "Flow_NeedsApproval_Yes",
          ],
          "outgoing": [
            "Flow_Approval_Approved",
          ],
          "flowElements": [
            {
              "$type": "bpmn:StartEvent",
              "id": "Event_ApprovalRequested",
              "name": "Approval requested",
              "isInterrupting": true,
              "parallelMultiple": false,
              "outgoing": [
                "Flow_ApprovalRequested_Review",
              ],
            },
            {
              "$type": "bpmn:UserTask",
              "id": "Task_ReviewRequest",
              "name": "Review request",
              "completionQuantity": 1,
              "isForCompensation": false,
              "startQuantity": 1,
              "incoming": [
                "Flow_ApprovalRequested_Review",
              ],
              "outgoing": [
                "Flow_Review_DecisionRecorded",
              ],
            },
            {
              "$type": "bpmn:EndEvent",
              "id": "Event_DecisionRecorded",
              "name": "Decision recorded",
              "incoming": [
                "Flow_Review_DecisionRecorded",
              ],
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_ApprovalRequested_Review",
              "sourceRef": "Event_ApprovalRequested",
              "targetRef": "Task_ReviewRequest",
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_Review_DecisionRecorded",
              "sourceRef": "Task_ReviewRequest",
              "targetRef": "Event_DecisionRecorded",
            },
          ],
        },
        {
          "$type": "bpmn:BoundaryEvent",
          "id": "Event_ApprovalOverdue",
          "name": "Two days elapsed",
          "attachedToRef": "SubProcess_Approval",
          "cancelActivity": false,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Overdue_Reminder",
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:TimerEventDefinition",
              "id": "TimerEventDefinition_ApprovalOverdue",
              "timeDuration": {
                "$type": "bpmn:FormalExpression",
                "id": "Expression_ApprovalOverdue",
                "body": "P2D",
              },
            },
          ],
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_SendReminder",
          "name": "Send reminder",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Overdue_Reminder",
          ],
          "outgoing": [
            "Flow_Reminder_Sent",
          ],
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_ReminderSent",
          "name": "Reminder sent",
          "incoming": [
            "Flow_Reminder_Sent",
          ],
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Approval_Approved",
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No",
          ],
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No",
          ],
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_ApprovalMerge",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_NeedsApproval_No",
            "Flow_Approved_Yes",
          ],
          "outgoing": [
            "Flow_Merge_Split",
          ],
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Split",
          "gatewayDirection": "Diverging",
          "incoming": [
            "Flow_Merge_Split",
          ],
          "outgoing": [
            "Flow_Split_CreateOrder",
            "Flow_Split_Notify",
          ],
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_CreateOrder",
          "name": "Create purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_CreateOrder",
          ],
          "outgoing": [
            "Flow_CreateOrder_SendOrder",
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Order",
              "targetRef": "DataObjectReference_Order",
            },
          ],
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_CreateOrder_SendOrder",
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation",
          ],
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation",
          ],
          "outgoing": [
            "Flow_Confirmation_Join",
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation",
            },
          ],
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_NotifyRequester",
          "name": "Notify requester",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_Notify",
          ],
          "outgoing": [
            "Flow_Notify_Join",
          ],
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Join",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_Confirmation_Join",
            "Flow_Notify_Join",
          ],
          "outgoing": [
            "Flow_Join_Placed",
          ],
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Join_Placed",
          ],
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false,
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Purchase request",
          "dataObjectRef": "DataObject_Request",
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Order",
          "name": "Purchase order",
          "isCollection": false,
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Order",
          "name": "Purchase order",
          "dataObjectRef": "DataObject_Order",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_Submit",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_SubmitRequest",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Submit_Route",
          "sourceRef": "Task_SubmitRequest",
          "targetRef": "Task_DetermineRoute",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Route_NeedsApproval",
          "sourceRef": "Task_DetermineRoute",
          "targetRef": "Gateway_NeedsApproval",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "SubProcess_Approval",
          "conditionExpression": {
            "$type": "bpmn:FormalExpression",
            "id": "Expression_NeedsApproval",
            "body": "amount > approvalThreshold",
          },
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_No",
          "name": "No",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "Gateway_ApprovalMerge",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approval_Approved",
          "sourceRef": "SubProcess_Approval",
          "targetRef": "Gateway_Approved",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Gateway_ApprovalMerge",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request",
          },
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Merge_Split",
          "sourceRef": "Gateway_ApprovalMerge",
          "targetRef": "Gateway_Split",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_CreateOrder",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_CreateOrder",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_CreateOrder_SendOrder",
          "sourceRef": "Task_CreateOrder",
          "targetRef": "Task_SendOrder",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Join",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Gateway_Join",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_Notify",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_NotifyRequester",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Notify_Join",
          "sourceRef": "Task_NotifyRequester",
          "targetRef": "Gateway_Join",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Join_Placed",
          "sourceRef": "Gateway_Join",
          "targetRef": "Event_OrderPlaced",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Overdue_Reminder",
          "sourceRef": "Event_ApprovalOverdue",
          "targetRef": "Task_SendReminder",
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Reminder_Sent",
          "sourceRef": "Task_SendReminder",
          "targetRef": "Event_ReminderSent",
        },
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Threshold",
          "text": "Requests below the approval threshold are approved automatically.",
          "textFormat": "text/plain",
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Threshold",
          "associationDirection": "None",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "TextAnnotation_Threshold",
        },
      ],
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order",
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation",
    },
  ],
});

interface OmgTypePart {
  readonly ctName: string;
  readonly abstract: boolean;
  readonly mixed: boolean;
  readonly attrs: readonly XmlElement[];
  readonly particles: readonly XmlElement[];
}

function createOmgXsdValidator(): { validate(xml: string): readonly string[] } {
  const parser = new DOMParser();
  const elements = new Map<string, XmlElement>();
  const complexTypes = new Map<string, XmlElement>();
  const subGroups = new Map<string, Set<string>>();
  for (const file of ["BPMN20.xsd", "Semantic.xsd"]) {
    const doc = parser.parseFromString(readFileSync(join(OMG_BPMN_VENDOR_DIR, file), "utf8"), "text/xml");
    const children = doc.documentElement?.childNodes ?? [];
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (!node || node.nodeType !== 1) continue;
      const el = node as XmlElement;
      const name = el.getAttribute("name");
      if (!name) continue;
      if (el.tagName === "xsd:element") elements.set(name, el);
      else if (el.tagName === "xsd:complexType") complexTypes.set(name, el);
    }
  }
  for (const [name, el] of elements) {
    let sg = el.getAttribute("substitutionGroup");
    while (sg) {
      const set = subGroups.get(sg) ?? new Set<string>();
      set.add(name);
      subGroups.set(sg, set);
      sg = elements.get(sg)?.getAttribute("substitutionGroup") ?? null;
    }
  }
  const chains = new Map<string, readonly OmgTypePart[] | null>();
  const getChain = (ctName: string): readonly OmgTypePart[] | null => {
    if (chains.has(ctName)) return chains.get(ctName)!;
    const ct = complexTypes.get(ctName);
    if (!ct) { chains.set(ctName, null); return null; }
    let base: string | null = null;
    let holder: XmlElement = ct;
    for (let i = 0; i < ct.childNodes.length; i++) {
      const c = ct.childNodes[i];
      if (c && c.nodeType === 1 && (c as XmlElement).tagName === "xsd:complexContent") {
        for (let j = 0; j < c.childNodes.length; j++) {
          const ext = c.childNodes[j];
          if (ext && ext.nodeType === 1 && (ext as XmlElement).tagName === "xsd:extension") {
            base = (ext as XmlElement).getAttribute("base");
            holder = ext as XmlElement;
          }
        }
      }
    }
    const baseChain = base ? getChain(base) : [];
    if (!baseChain) { chains.set(ctName, null); return null; }
    const attrs: XmlElement[] = [];
    const particles: XmlElement[] = [];
    for (let i = 0; i < holder.childNodes.length; i++) {
      const c = holder.childNodes[i];
      if (!c || c.nodeType !== 1) continue;
      const cel = c as XmlElement;
      if (cel.tagName === "xsd:attribute") attrs.push(cel);
      else if (cel.tagName === "xsd:sequence" || cel.tagName === "xsd:choice") particles.push(cel);
    }
    const res = [...baseChain, {
      ctName, abstract: ct.getAttribute("abstract") === "true",
      mixed: ct.getAttribute("mixed") === "true", attrs, particles,
    }];
    chains.set(ctName, res);
    return res;
  };
  const matchParticle = (
    node: XmlElement, children: readonly XmlElement[], idx: number, localTypes: Map<XmlElement, string>,
  ): number[] => {
    const min = Number(node.getAttribute("minOccurs") || "1");
    const maxAttr = node.getAttribute("maxOccurs") || "1";
    const max = maxAttr === "unbounded" ? Infinity : Number(maxAttr);
    if (node.tagName === "xsd:element") {
      const ref = node.getAttribute("ref"), localName = node.getAttribute("name");
      const localType = node.getAttribute("type");
      let count = 0;
      const matches = (el: XmlElement) => ref
        ? (el.localName === ref || (subGroups.get(ref)?.has(el.localName ?? "") ?? false))
        : el.localName === localName;
      while (count < max && idx < children.length && matches(children[idx]!)) {
        if (localType) localTypes.set(children[idx]!, localType);
        idx++;
        count++;
      }
      return count >= min ? [idx] : [];
    }
    const kids: XmlElement[] = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (!c || c.nodeType !== 1) continue;
      const cel = c as XmlElement;
      if (cel.tagName === "xsd:element" || cel.tagName === "xsd:sequence" || cel.tagName === "xsd:choice") {
        kids.push(cel);
      }
    }
    let positions = [idx];
    const all = min === 0 ? [idx] : [];
    for (let rep = 1; rep <= Math.min(max, children.length - idx + 1); rep++) {
      let nextPos: number[];
      if (node.tagName === "xsd:sequence") {
        let cur = positions;
        for (const k of kids) {
          const step: number[] = [];
          for (const p of cur) step.push(...matchParticle(k, children, p, localTypes));
          cur = [...new Set(step)];
          if (cur.length === 0) break;
        }
        nextPos = cur;
      } else {
        const step: number[] = [];
        for (const p of positions) for (const k of kids) step.push(...matchParticle(k, children, p, localTypes));
        nextPos = [...new Set(step)];
      }
      positions = nextPos;
      if (positions.length === 0) break;
      if (rep >= min) all.push(...positions);
      if (max === 1) break;
    }
    return [...new Set(all)];
  };
  return {
    validate(xml: string): readonly string[] {
      const doc = parser.parseFromString(xml, "text/xml");
      const errors: string[] = [];
      const checkEl = (el: XmlElement, declaredType: string): void => {
        const xsiType = el.getAttribute("xsi:type");
        const effType = xsiType ? xsiType.replace(/^bpmn:/, "") : declaredType;
        const chain = getChain(effType);
        if (!chain) { errors.push(`${el.tagName}: unknown complexType ${effType}`); return; }
        if (xsiType && !chain.some((p) => p.ctName === declaredType)) {
          errors.push(`${el.tagName}: ${effType} does not derive from ${declaredType}`);
        }
        if (chain.at(-1)?.abstract) { errors.push(`${el.tagName}: abstract type ${effType}`); return; }
        const allowedAttrs = new Map<string, XmlElement>();
        for (const part of chain) for (const a of part.attrs) allowedAttrs.set(a.getAttribute("name")!, a);
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i]!;
          if (attr.name.startsWith("xmlns:") || attr.name === "xmlns" || attr.name === "xsi:type") continue;
          if (!allowedAttrs.has(attr.name)) errors.push(`${el.tagName}: disallowed attr ${attr.name}`);
        }
        for (const [aName, attrEl] of allowedAttrs) {
          if (attrEl.getAttribute("use") === "required" && !el.hasAttribute(aName)) {
            errors.push(`${el.tagName}: missing required attr ${aName}`);
          }
        }
        const childEls: XmlElement[] = [];
        for (let i = 0; i < el.childNodes.length; i++) {
          const c = el.childNodes[i];
          if (!c) continue;
          if (c.nodeType === 1) childEls.push(c as XmlElement);
          else if (c.nodeType === 3 && (c.nodeValue ?? "").trim() !== "" && !chain.some((p) => p.mixed)) {
            errors.push(`${el.tagName}: unexpected text on ${effType}`);
          }
        }
        const localTypes = new Map<XmlElement, string>();
        let positions = [0];
        for (const part of chain) {
          for (const particle of part.particles) {
            const next: number[] = [];
            for (const p of positions) next.push(...matchParticle(particle, childEls, p, localTypes));
            positions = [...new Set(next)];
            if (positions.length === 0) break;
          }
          if (positions.length === 0) break;
        }
        if (!positions.includes(childEls.length)) {
          errors.push(`${el.tagName} (${effType}): invalid child sequence`);
        }
        for (const child of childEls) {
          const cType = localTypes.get(child) ?? elements.get(child.localName ?? "")?.getAttribute("type");
          if (!cType) { errors.push(`${child.tagName}: no XSD type`); continue; }
          if (cType.startsWith("xsd:") || cType === "tQName") continue;
          checkEl(child, cType);
        }
      };
      const root = doc.documentElement;
      const rootType = root ? elements.get(root.localName ?? "")?.getAttribute("type") : null;
      if (!root || !rootType) return ["missing root definitions element"];
      checkEl(root, rootType);
      return errors;
    },
  };
}

interface ParsedBpmnResult {
  readonly root: Record<string, unknown>;
  readonly warnings: readonly string[];
}

function parseScalarText(raw: string, slot: FlattenedSlot): unknown {
  if (slot.type === "Boolean") return raw === "true";
  if (slot.type === "Integer") return Number(raw);
  return raw;
}

function isSlotNamedInW2(slot: FlattenedSlot, tables: BpmnLowerTables): boolean {
  const ser = slot.xml?.serialize;
  return ser === "property" || ser === "xsi:type"
    || tables.localSchemaSlots.has(`${slot.declaringType}.${slot.name}`);
}

/** Descriptor-driven XML reader (test helper modeling bpmn-moddle 10.3.1 parse behavior). */
function parseBpmnXml(xml: string, index: BpmnTreeIndex, tables: BpmnLowerTables): ParsedBpmnResult {
  const warnings: string[] = [];
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const rootEl = doc.documentElement;
  if (!rootEl || rootEl.localName !== "definitions") {
    throw new Error("missing root definitions element");
  }
  const usable = [...index.typeMap.keys()];
  const parseElement = (el: XmlElement, localType: string): Record<string, unknown> => {
    const info = index.typeMap.get(localType);
    if (!info) return { $type: el.tagName };
    const out: Record<string, unknown> = { $type: `${index.prefix}:${localType}` };
    const attrs: Record<string, string> = {};
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i]!;
      if (a.name === "xmlns" || a.name.startsWith("xmlns:") || a.name === "xsi:type") {
        attrs[a.name] = a.value;
        continue;
      }
      const slot = info.slots.get(a.name);
      if (slot && slot.isAttr) {
        out[slot.name] = parseScalarText(a.value, slot);
      } else {
        attrs[a.name] = a.value;
        warnings.push(`unknown attribute <${a.name}>`);
      }
    }
    if (Object.keys(attrs).length > 0) out["$attrs"] = attrs;

    const childMap = new Map<string, { slot: FlattenedSlot; childType?: string }>();
    for (const s of info.slots.values()) {
      if (s.isAttr || s.isBody || s.isId) continue;
      if (!isContainmentSlot(s, index.enums)) {
        childMap.set(s.name, { slot: s });
      } else if (isSlotNamedInW2(s, tables)) {
        childMap.set(s.name, { slot: s, childType: s.type });
      } else {
        for (const u of usable) {
          if (s.type === "Element" || index.isSubtype(u, s.type)) {
            childMap.set(lowerFirst(u), { slot: s, childType: u });
          }
        }
      }
    }

    let rawBody = "";
    const genericChildren: Record<string, unknown>[] = [];
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (!child) continue;
      if (child.nodeType === 3 || child.nodeType === 4) {
        rawBody += child.nodeValue ?? "";
        continue;
      }
      if (child.nodeType !== 1) continue;
      const cel = child as XmlElement;
      const isBpmnNs = cel.prefix === index.prefix || cel.namespaceURI === BPMN_XML_NAMESPACE;
      const target = isBpmnNs ? childMap.get(cel.localName ?? "") : undefined;
      if (!target) {
        warnings.push(`unparsable content <${cel.tagName}> detected`);
        genericChildren.push({ $type: cel.tagName });
        continue;
      }
      const { slot } = target;
      let val: unknown;
      if (!isContainmentSlot(slot, index.enums)) {
        let txt = "";
        for (let j = 0; j < cel.childNodes.length; j++) {
          const tn = cel.childNodes[j];
          if (tn && (tn.nodeType === 3 || tn.nodeType === 4)) txt += tn.nodeValue ?? "";
        }
        const normalized = slot.isReference ? txt.trim()
          : slot.type === "String" ? (/\S/.test(txt) ? txt : "") : txt;
        val = parseScalarText(normalized, slot);
      } else {
        let childType = target.childType!;
        const xsiAttr = cel.getAttribute("xsi:type");
        if (slot.xml?.serialize === "xsi:type" && xsiAttr) {
          const pfx = `${index.prefix}:${tables.typePrefix}`;
          if (xsiAttr.startsWith(pfx)) {
            const sub = xsiAttr.slice(pfx.length);
            if (index.typeMap.has(sub) && (slot.type === "Element" || index.isSubtype(sub, slot.type))) {
              childType = sub;
            }
          }
        }
        val = parseElement(cel, childType);
      }
      if (slot.isMany) {
        if (!Array.isArray(out[slot.name])) out[slot.name] = [];
        (out[slot.name] as unknown[]).push(val);
      } else {
        out[slot.name] = val;
      }
    }
    if (genericChildren.length > 0) out["$children"] = genericChildren;
    const bodySlot = [...info.slots.values()].find((s) => s.isBody);
    if (bodySlot && /\S/.test(rawBody)) out[bodySlot.name] = rawBody;
    return out;
  };
  return { root: parseElement(rootEl, "Definitions"), warnings };
}

/** Projects a parsed BPMN model back to CG-1 with explicit defaults and preserved $attrs/$children. */
function projectParsedBpmn(node: Record<string, unknown>, index: BpmnTreeIndex): Record<string, unknown> {
  const rawType = node["$type"];
  const pfx = `${index.prefix}:`;
  if (typeof rawType !== "string" || !rawType.startsWith(pfx)) return structuredClone(node);
  const info = index.typeMap.get(rawType.slice(pfx.length));
  if (!info) return structuredClone(node);
  const out: Record<string, unknown> = { $type: rawType };
  if (Object.hasOwn(node, "$attrs")) out["$attrs"] = structuredClone(node["$attrs"]);
  if (Object.hasOwn(node, "$children")) out["$children"] = structuredClone(node["$children"]);
  for (const slot of info.slots.values()) {
    if (Object.hasOwn(node, slot.name) && node[slot.name] !== undefined) {
      const val = node[slot.name];
      if (slot.isMany && Array.isArray(val)) {
        if (val.length > 0) {
          out[slot.name] = isContainmentSlot(slot, index.enums)
            ? val.map((item) => projectParsedBpmn(item as Record<string, unknown>, index))
            : [...val];
        }
      } else if (isContainmentSlot(slot, index.enums) && isPlainObject(val)) {
        out[slot.name] = projectParsedBpmn(val, index);
      } else {
        out[slot.name] = val;
      }
    } else if (slot.default !== undefined) {
      out[slot.name] = slot.default;
    }
  }
  return out;
}

interface X7Cell {
  readonly typeName: string;
  readonly slotName: string;
  readonly form: "containment-type" | "containment-slot" | "attribute" | "element" | "enum" | "body";
  readonly childType?: string;
  readonly enumLiteral?: string;
  readonly expectsXsiType: boolean;
  readonly tree: Record<string, unknown>;
}

/** Generates all 1,054 X-7 coverage cells over the 108 usable types and 271 non-id slots. */
function generateX7Cells(index: BpmnTreeIndex, tables: BpmnLowerTables): {
  readonly cells: readonly X7Cell[];
  readonly reachableTypes: number;
  readonly uniqueSlots: number;
  readonly counts: Record<X7Cell["form"], number>;
} {
  const usable = [...index.typeMap.keys()];
  const pathFromDefs = new Map<string, readonly { owner: string; slot: FlattenedSlot; child: string }[]>([
    ["Definitions", []],
  ]);
  const queue = ["Definitions"];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const info = index.typeMap.get(cur)!;
    for (const s of info.slots.values()) {
      if (!isContainmentSlot(s, index.enums)) continue;
      for (const u of usable) {
        if ((s.type === "Element" || index.isSubtype(u, s.type)) && !pathFromDefs.has(u)) {
          pathFromDefs.set(u, [...pathFromDefs.get(cur)!, { owner: cur, slot: s, child: u }]);
          queue.push(u);
        }
      }
    }
  }

  const cells: X7Cell[] = [];
  const seenSlots = new Set<string>();
  const counts: Record<X7Cell["form"], number> = {
    "containment-type": 0, "containment-slot": 0, attribute: 0, element: 0, enum: 0, body: 0,
  };

  for (const targetType of usable) {
    const info = index.typeMap.get(targetType)!;
    for (const s of info.slots.values()) {
      if (s.isId) continue;
      seenSlots.add(`${s.declaringType}.${s.name}`);
      const isCont = isContainmentSlot(s, index.enums);
      const isEnum = !isCont && index.enums.has(s.type);
      const variants: { childType?: string; enumLiteral?: string }[] = isCont
        ? usable.filter((u) => s.type === "Element" || index.isSubtype(u, s.type)).map((childType) => ({ childType }))
        : isEnum
          ? [...index.enums.get(s.type)!].map((enumLiteral) => ({ enumLiteral }))
          : [{}];

      for (const variant of variants) {
        let seq = 1;
        const freshId = (p: string) => `${p}_${seq++}`;
        const pool = new Map<string, string>();
        const pickTarget = (refType: string): string => {
          if (refType === "Element" || refType === "BaseElement") return pool.get("Task")!;
          if (pool.has(refType)) return pool.get(refType)!;
          const cand = usable.find((u) => index.isSubtype(u, refType) && index.typeMap.get(u)!.idSlot !== undefined)!;
          return pool.get(cand)!;
        };
        const makeMin = (tName: string): Record<string, unknown> => {
          const ti = index.typeMap.get(tName)!;
          const n: Record<string, unknown> = { $type: `${index.prefix}:${tName}` };
          if (ti.idSlot) n[ti.idSlot.name] = freshId(tName);
          for (const d of ti.defaults) n[d.name] = d.default;
          for (const { slot, minOccurs } of ti.required) {
            if (!Object.hasOwn(n, slot.name)) n[slot.name] = makeVal(slot, minOccurs);
          }
          return n;
        };
        const makeVal = (slot: FlattenedSlot, count = 1, childOverride?: string, litOverride?: string): unknown => {
          if (slot.isReference) {
            const id = pickTarget(slot.type);
            return slot.isMany ? Array.from({ length: count }, () => id) : id;
          }
          if (slot.type === "String") {
            const v = slot.default === "val" ? "val2" : "val";
            return slot.isMany ? Array.from({ length: count }, () => v) : v;
          }
          if (slot.type === "Boolean") {
            const v = slot.default !== true;
            return slot.isMany ? Array.from({ length: count }, () => v) : v;
          }
          if (slot.type === "Integer") {
            const v = slot.default === 1 ? 2 : 1;
            return slot.isMany ? Array.from({ length: count }, () => v) : v;
          }
          if (!SCALAR_TYPES.has(slot.type) && index.enums.has(slot.type)) {
            const lit = litOverride ?? [...index.enums.get(slot.type)!][0]!;
            return slot.isMany ? Array.from({ length: count }, () => lit) : lit;
          }
          const ct = childOverride ?? (slot.type === "Element" ? "Documentation"
            : usable.find((u) => index.isSubtype(u, slot.type))!);
          return slot.isMany ? Array.from({ length: count }, () => makeMin(ct)) : makeMin(ct);
        };
        const reg = (t: string, n: Record<string, unknown>) => {
          if (typeof n["id"] === "string" && !pool.has(t)) pool.set(t, n["id"]);
          return n;
        };

        const msg = reg("Message", makeMin("Message"));
        const sig = reg("Signal", makeMin("Signal"));
        const err = reg("Error", makeMin("Error"));
        const esc = reg("Escalation", makeMin("Escalation"));
        const itemDef = reg("ItemDefinition", makeMin("ItemDefinition"));
        const ep = reg("EndPoint", makeMin("EndPoint"));
        const ds = reg("DataStore", makeMin("DataStore"));
        const resParam = reg("ResourceParameter", { $type: "bpmn:ResourceParameter", id: freshId("RP"),
          isRequired: false });
        const resource = reg("Resource", { $type: "bpmn:Resource", id: freshId("Res"), name: "R",
          resourceParameters: [resParam] });
        const catVal = reg("CategoryValue", { $type: "bpmn:CategoryValue", id: freshId("CV"), value: "CV" });
        const cat = reg("Category", { $type: "bpmn:Category", id: freshId("Cat"), categoryValue: [catVal] });
        const corrKey = reg("CorrelationKey", { $type: "bpmn:CorrelationKey", id: freshId("CK") });
        const part = reg("Participant", { $type: "bpmn:Participant", id: freshId("Part") });
        const task = reg("Task", { $type: "bpmn:Task", id: freshId("Task"), isForCompensation: false,
          startQuantity: 1, completionQuantity: 1 });
        const linkEv = reg("LinkEventDefinition", { $type: "bpmn:LinkEventDefinition", id: freshId("LED"), name: "L" });
        const startEv = reg("StartEvent", { $type: "bpmn:StartEvent", id: freshId("SE"), isInterrupting: true,
          parallelMultiple: false, eventDefinitions: [linkEv] });
        const sf = reg("SequenceFlow", { $type: "bpmn:SequenceFlow", id: freshId("SF"),
          sourceRef: startEv["id"], targetRef: task["id"] });
        startEv["outgoing"] = [sf["id"]];
        task["incoming"] = [sf["id"]];
        const dObj = reg("DataObject", { $type: "bpmn:DataObject", id: freshId("DO"), isCollection: false });
        const di = reg("DataInput", { $type: "bpmn:DataInput", id: freshId("DI"), isCollection: false });
        const dout = reg("DataOutput", { $type: "bpmn:DataOutput", id: freshId("DOu"), isCollection: false });
        const inSet = reg("InputSet", { $type: "bpmn:InputSet", id: freshId("IS"), dataInputRefs: [di["id"]] });
        const outSetEl = reg("OutputSet", { $type: "bpmn:OutputSet", id: freshId("OS"),
          dataOutputRefs: [dout["id"]] });
        task["ioSpecification"] = reg("InputOutputSpecification", {
          $type: "bpmn:InputOutputSpecification", id: freshId("IO"),
          dataInputs: [di], dataOutputs: [dout], inputSets: [inSet], outputSets: [outSetEl],
        });
        const proc = reg("Process", { $type: "bpmn:Process", id: freshId("Proc"), isExecutable: false,
          isClosed: false, processType: "None", flowElements: [startEv, task, sf, dObj] });
        const op = reg("Operation", { $type: "bpmn:Operation", id: freshId("Op"), name: "op",
          inMessageRef: msg["id"] });
        const iface = reg("Interface", { $type: "bpmn:Interface", id: freshId("If"), name: "if",
          operations: [op] });
        const corrProp = reg("CorrelationProperty", {
          $type: "bpmn:CorrelationProperty", id: freshId("CP"),
          correlationPropertyRetrievalExpression: [{
            $type: "bpmn:CorrelationPropertyRetrievalExpression", id: freshId("CPRE"), messageRef: msg["id"],
            messagePath: { $type: "bpmn:FormalExpression", id: freshId("FE"), body: "x" },
          }],
        });
        const conv = reg("Conversation", { $type: "bpmn:Conversation", id: freshId("Conv") });
        const mf = reg("MessageFlow", { $type: "bpmn:MessageFlow", id: freshId("MF"),
          sourceRef: part["id"], targetRef: task["id"] });
        const collab = reg("Collaboration", {
          $type: "bpmn:Collaboration", id: freshId("Col"), isClosed: false,
          participants: [part], messageFlows: [mf], conversations: [conv], correlationKeys: [corrKey],
        });
        const defs: Record<string, unknown> = {
          $type: "bpmn:Definitions", id: freshId("Definitions"), targetNamespace: "https://example.org/x7",
          expressionLanguage: "http://www.w3.org/1999/XPath", typeLanguage: "http://www.w3.org/2001/XMLSchema",
          rootElements: [collab, proc, msg, sig, err, esc, itemDef, ep, ds, resource, cat, iface, corrProp],
        };
        for (const u of usable) {
          if (!pool.has(u)) {
            const found = usable.find((x) => index.isSubtype(x, u) && pool.has(x));
            if (found) pool.set(u, pool.get(found)!);
          }
        }
        reg("Activity", task);
        reg("FlowNode", task);
        reg("BaseElement", task);
        reg("EventDefinition", linkEv);
        reg("InteractionNode", part);
        reg("ItemAwareElement", dObj);
        reg("ConversationNode", conv);

        const targetNode = targetType === "Definitions" ? defs : makeMin(targetType);
        let targetParent: Record<string, unknown> = defs;
        let lastSlotName = "";
        if (targetType !== "Definitions") {
          const chain = pathFromDefs.get(targetType)!;
          let parent = defs;
          for (let i = 0; i < chain.length - 1; i++) {
            const step = chain[i]!;
            if (!Object.hasOwn(parent, step.slot.name)) {
              const nextNode = makeMin(step.child);
              parent[step.slot.name] = step.slot.isMany ? [nextNode] : nextNode;
              parent = nextNode;
            } else {
              const curVal = parent[step.slot.name];
              const list = step.slot.isMany ? (curVal as Record<string, unknown>[])
                : [curVal as Record<string, unknown>];
              const found = list.find((x) => x["$type"] === `bpmn:${step.child}`);
              if (found) parent = found;
              else {
                const nextNode = makeMin(step.child);
                if (step.slot.isMany) (curVal as Record<string, unknown>[]).push(nextNode);
                else parent[step.slot.name] = nextNode;
                parent = nextNode;
              }
            }
          }
          const last = chain.at(-1)!;
          lastSlotName = last.slot.name;
          if (last.slot.name === "resourceParameterBindings" && !Object.hasOwn(parent, "resourceRef")) {
            parent["resourceRef"] = resource["id"];
          }
          if (last.slot.isMany) {
            if (!Array.isArray(parent[last.slot.name])) parent[last.slot.name] = [];
            (parent[last.slot.name] as unknown[]).push(targetNode);
          } else {
            parent[last.slot.name] = targetNode;
          }
          targetParent = parent;
        }

        if (s.name === "resourceParameterBindings" && !Object.hasOwn(targetNode, "resourceRef")) {
          targetNode["resourceRef"] = resource["id"];
        }
        if ((s.name === "incoming" || s.name === "outgoing") && lastSlotName === "flowElements") {
          const loopSf = {
            $type: "bpmn:SequenceFlow", id: freshId("SF_Loop"),
            sourceRef: targetNode["id"], targetRef: targetNode["id"],
          };
          (targetParent["flowElements"] as unknown[]).push(loopSf);
          targetNode["incoming"] = [loopSf["id"]];
          targetNode["outgoing"] = [loopSf["id"]];
        } else if (s.name !== "incoming" && s.name !== "outgoing") {
          const val = makeVal(s, 1, variant.childType, variant.enumLiteral);
          if (s.name === "rootElements" && Array.isArray(defs["rootElements"])) {
            defs["rootElements"] = [...(defs["rootElements"] as unknown[]), ...(val as unknown[])];
          } else {
            targetNode[s.name] = val;
            if (!isCont && !isEnum && (s.type === "String" || s.type === "Boolean" || s.type === "Integer")) {
              const got = targetNode[s.name];
              const items = s.isMany && Array.isArray(got) ? got : [got];
              for (const item of items as unknown[]) expect(item).not.toBe(s.default);
            }
          }
        }

        const rank = (el: unknown) => {
          const lt = ((el as Record<string, unknown>)["$type"] as string).slice(5);
          return index.isSubtype(lt, "Collaboration") ? 0 : index.isSubtype(lt, "Process") ? 1 : 2;
        };
        (defs["rootElements"] as unknown[]).sort((a, b) => rank(a) - rank(b));
        const syncN3 = (node: Record<string, unknown>): void => {
          const lt = (node["$type"] as string).slice(5);
          const ni = index.typeMap.get(lt);
          if (!ni) return;
          if (Array.isArray(node["flowElements"])) {
            const expIn = new Map<string, string[]>(), expOut = new Map<string, string[]>();
            for (const el of node["flowElements"] as Record<string, unknown>[]) {
              if (index.isSubtype((el["$type"] as string).slice(5), "SequenceFlow")) {
                const id = el["id"] as string, src = el["sourceRef"] as string, tgt = el["targetRef"] as string;
                expOut.set(src, [...(expOut.get(src) ?? []), id]);
                expIn.set(tgt, [...(expIn.get(tgt) ?? []), id]);
              }
            }
            for (const el of node["flowElements"] as Record<string, unknown>[]) {
              if (index.isSubtype((el["$type"] as string).slice(5), "FlowNode")) {
                const id = el["id"] as string;
                const inc = expIn.get(id) ?? [], out = expOut.get(id) ?? [];
                if (inc.length > 0) el["incoming"] = inc; else delete el["incoming"];
                if (out.length > 0) el["outgoing"] = out; else delete el["outgoing"];
              }
            }
          }
          for (const [sn, sl] of ni.slots) {
            if (!isContainmentSlot(sl, index.enums) || !Object.hasOwn(node, sn)) continue;
            const v = node[sn];
            for (const c of sl.isMany ? (v as Record<string, unknown>[]) : [v as Record<string, unknown>]) syncN3(c);
          }
        };
        syncN3(defs);

        const form: X7Cell["form"] = isCont
          ? (isSlotNamedInW2(s, tables) ? "containment-slot" : "containment-type")
          : s.isBody ? "body" : isEnum ? "enum" : s.isAttr ? "attribute" : "element";
        counts[form]++;
        cells.push({
          typeName: targetType,
          slotName: s.name,
          form,
          ...(variant.childType ? { childType: variant.childType } : {}),
          ...(variant.enumLiteral ? { enumLiteral: variant.enumLiteral } : {}),
          expectsXsiType: s.xml?.serialize === "xsi:type" && variant.childType !== undefined
            && variant.childType !== s.type,
          tree: defs,
        });
      }
    }
  }
  return { cells, reachableTypes: pathFromDefs.size, uniqueSlots: seenSlots.size, counts };
}

function assertRoundTripPasses(
  tree: Record<string, unknown>,
  label: string,
  index: BpmnTreeIndex,
  tables: BpmnLowerTables,
  xsd: { validate(xml: string): readonly string[] },
): string {
  const { xml, diagnostics } = lowerToSemanticXml(tree);
  expect(diagnostics, `${label} diagnostics`).toStrictEqual([]);
  expect(xsd.validate(xml), `${label} XSD`).toStrictEqual([]);
  const parsed = parseBpmnXml(xml, index, tables);
  expect(parsed.warnings, `${label} warnings`).toStrictEqual([]);
  const projected = projectParsedBpmn(parsed.root, index);
  const expectedCanonical = canonicalBytes(tree);
  expect(canonicalBytes(projected) === expectedCanonical, `${label} differs before NX`).toBe(false);
  const normalized = normalizeXmlTree(projected);
  expect(canonicalBytes(normalized), `${label} canonical after NX`).toBe(expectedCanonical);
  return xml;
}

describe("bpmn@2 round-trip B-I, B-X, X-7 (1,054 cells), NX-4 refusals, and N-7 strings (L2c)", () => {
  it("passes B-I and B-X on both §6.7 neutral examples and handles mixed content + redundant xsi:type", () => {
    expect(sha256Hex(canonicalBytes(AS_IS_TREE))).toBe(
      "510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36",
    );
    expect(sha256Hex(canonicalBytes(TO_BE_TREE))).toBe(
      "7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8",
    );
    const index = getTreeIndex();
    const tables = getLowerTables();
    const xsd = createOmgXsdValidator();

    const asIsXml = assertRoundTripPasses(AS_IS_TREE, "as-is", index, tables, xsd);
    expect(sha256Hex(asIsXml)).toBe("7b1ab203c01ed328b065a4c7d764a17dd7b508ce558f25f548914727f48df6d4");
    const toBeXml = assertRoundTripPasses(TO_BE_TREE, "to-be", index, tables, xsd);
    expect(sha256Hex(toBeXml)).toBe("a3e3cb646ec3075f16987575812123074c591a4576f2fde889542f69142bcfec");

    const asIsParsed = projectParsedBpmn(parseBpmnXml(asIsXml, index, tables).root, index);
    expect(asIsParsed["$attrs"]).toStrictEqual({ "xmlns:bpmn": BPMN_XML_NAMESPACE });
    const toBeParsed = projectParsedBpmn(parseBpmnXml(toBeXml, index, tables).root, index);
    expect(toBeParsed["$attrs"]).toStrictEqual({
      "xmlns:bpmn": BPMN_XML_NAMESPACE,
      "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
    });

    const mixedExprTree = {
      $type: "bpmn:Definitions",
      id: "Defs_Mixed",
      targetNamespace: "https://example.org/mixed",
      expressionLanguage: "http://www.w3.org/1999/XPath",
      typeLanguage: "http://www.w3.org/2001/XMLSchema",
      rootElements: [{
        $type: "bpmn:Process",
        id: "Proc_Mixed",
        isExecutable: false,
        flowElements: [
          {
            $type: "bpmn:StartEvent", id: "SE_M", isInterrupting: true, parallelMultiple: false,
            outgoing: ["SF_M1", "SF_M2"],
          },
          { $type: "bpmn:EndEvent", id: "EE_M", incoming: ["SF_M1", "SF_M2"] },
          {
            $type: "bpmn:SequenceFlow", id: "SF_M1", sourceRef: "SE_M", targetRef: "EE_M",
            conditionExpression: {
              $type: "bpmn:FormalExpression",
              id: "E_Formal",
              language: "urn:l",
              documentation: [
                { $type: "bpmn:Documentation", id: "D1", text: "Note", textFormat: "text/plain" },
                { $type: "bpmn:Documentation", id: "D2", text: "Two", textFormat: "text/plain" },
              ],
              body: "x > 1 && y < \"2\"",
            },
          },
          {
            $type: "bpmn:SequenceFlow", id: "SF_M2", sourceRef: "SE_M", targetRef: "EE_M",
            conditionExpression: {
              $type: "bpmn:Expression",
              id: "E_Plain",
              documentation: [{ $type: "bpmn:Documentation", id: "D3", text: "Plain", textFormat: "text/plain" }],
              body: "plain text",
            },
          },
        ],
      }],
    };
    assertRoundTripPasses(mixedExprTree, "mixed children+body", index, tables, xsd);

    const redundantXsiXml = lowerToSemanticXml(mixedExprTree).xml.replace(
      "<bpmn:conditionExpression id=\"E_Plain\">",
      "<bpmn:conditionExpression xsi:type=\"bpmn:tExpression\" id=\"E_Plain\">",
    );
    expect(xsd.validate(redundantXsiXml)).toStrictEqual([]);
    const redundantParsed = parseBpmnXml(redundantXsiXml, index, tables);
    expect(redundantParsed.warnings).toStrictEqual([]);
    const redundantProjected = projectParsedBpmn(redundantParsed.root, index);
    expect(canonicalBytes(redundantProjected) === canonicalBytes(mixedExprTree)).toBe(false);
    expect(canonicalBytes(normalizeXmlTree(redundantProjected))).toBe(canonicalBytes(mixedExprTree));
  });

  it("passes B-I and B-X on all 1,054 X-7 cells across 108 usable types and 271 slots", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();
    const xsd = createOmgXsdValidator();
    const matrix = generateX7Cells(index, tables);

    expect(matrix.reachableTypes).toBe(108);
    expect(matrix.uniqueSlots).toBe(271);
    expect(matrix.counts).toStrictEqual({
      "containment-type": 596,
      "containment-slot": 61,
      attribute: 232,
      element: 122,
      enum: 40,
      body: 3,
    });
    expect(matrix.cells).toHaveLength(1054);

    let xsiTrueCount = 0;
    let xsiSlotCells = 0;
    for (const cell of matrix.cells) {
      const label = `${cell.typeName}.${cell.slotName}${cell.childType ? `(${cell.childType})` : ""}`;
      expect(validateBpmnTree(cell.tree), `${label} tree valid`).toStrictEqual({ valid: true, findings: [] });
      const xml = assertRoundTripPasses(cell.tree, label, index, tables, xsd);
      const slot = index.typeMap.get(cell.typeName)!.slots.get(cell.slotName)!;
      if (slot.xml?.serialize === "xsi:type") {
        xsiSlotCells++;
        const hasXsi = xml.includes(`xsi:type="bpmn:t${cell.childType}"`);
        expect(hasXsi, `${label} xsi:type presence`).toBe(cell.expectsXsiType);
        if (cell.expectsXsiType) xsiTrueCount++;
      }
    }
    expect(xsiSlotCells).toBe(29);
    expect(xsiTrueCount).toBe(14);
  });

  it("keeps all 30 defaulted scalar X-7 cells explicit with spec lines (C-L2c-m1)", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();
    const matrix = generateX7Cells(index, tables);
    const expected: readonly { readonly type: string; readonly slot: string; readonly spec: string;
      readonly def: unknown }[] = [
      { type: "ManualTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "UserTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "ServiceTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "SubProcess", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "CallActivity", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "Task", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "SendTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "ReceiveTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "ScriptTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "BusinessRuleTask", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "AdHocSubProcess", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "Transaction", slot: "startQuantity", spec: "2305-2308", def: 1 },
      { type: "ManualTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "UserTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "ServiceTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "SubProcess", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "CallActivity", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "Task", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "SendTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "ReceiveTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "ScriptTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "BusinessRuleTask", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "AdHocSubProcess", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "Transaction", slot: "completionQuantity", spec: "2316-2319", def: 1 },
      { type: "ParticipantMultiplicity", slot: "maximum", spec: "1977-1980", def: 1 },
      { type: "StartEvent", slot: "isInterrupting", spec: "591-594", def: true },
      { type: "BoundaryEvent", slot: "cancelActivity", spec: "679-682", def: true },
      { type: "AdHocSubProcess", slot: "cancelRemainingInstances", spec: "2601-2604", def: true },
      { type: "CompensateEventDefinition", slot: "waitForCompletion", spec: "770-773", def: true },
      { type: "DataStore", slot: "isUnlimited", spec: "1256-1259", def: true },
    ];
    expect(expected).toHaveLength(30);
    for (const e of expected) {
      const label = `${e.type}.${e.slot} spec ${e.spec}`;
      const info = index.typeMap.get(e.type)!.slots.get(e.slot)!;
      expect(info.default, `${label} default`).toBe(e.def);
      const found = matrix.cells.filter((c) => c.typeName === e.type && c.slotName === e.slot);
      expect(found, `${label} cells`).toHaveLength(1);
    }
  });

  it("enforces the five NX-4 refusals on both examples and leaves the offending attribute", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();

    for (const [name, tree] of [["as-is", AS_IS_TREE], ["to-be", TO_BE_TREE]] as const) {
      const baseXml = lowerToSemanticXml(tree).xml;
      const baseCanonical = canonicalBytes(tree);

      const muts: readonly {
        readonly label: string;
        readonly xml: string;
        readonly expectWarn: readonly string[];
        readonly inspect: (norm: Record<string, unknown>) => unknown;
        readonly expectedAttr: Record<string, string>;
      }[] = [
        {
          label: `${name}: data-origin on UserTask`,
          xml: baseXml.replace("<bpmn:userTask id=\"Task_ReviewRequest\"",
            "<bpmn:userTask id=\"Task_ReviewRequest\" data-origin=\"x\""),
          expectWarn: ["unknown attribute <data-origin>"],
          inspect: (norm) => {
            const proc = (norm["rootElements"] as Record<string, unknown>[])[1]!;
            const fe = proc["flowElements"] as Record<string, unknown>[];
            const ut = fe.find((e) => e["id"] === "Task_ReviewRequest")
              ?? (fe.find((e) => e["id"] === "SubProcess_Approval")!["flowElements"] as Record<string, unknown>[])
                .find((e) => e["id"] === "Task_ReviewRequest")!;
            return ut["$attrs"];
          },
          expectedAttr: { "data-origin": "x" },
        },
        {
          label: `${name}: wrong xsi:type on UserTask`,
          xml: (baseXml.includes("xmlns:xsi=")
            ? baseXml
            : baseXml.replace(
              "<bpmn:definitions ",
              "<bpmn:definitions xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" ",
            ))
            .replace(
              "<bpmn:userTask id=\"Task_ReviewRequest\"",
              "<bpmn:userTask id=\"Task_ReviewRequest\" xsi:type=\"bpmn:tTask\"",
            ),
          expectWarn: [],
          inspect: (norm) => {
            const proc = (norm["rootElements"] as Record<string, unknown>[])[1]!;
            const fe = proc["flowElements"] as Record<string, unknown>[];
            const ut = fe.find((e) => e["id"] === "Task_ReviewRequest")
              ?? (fe.find((e) => e["id"] === "SubProcess_Approval")!["flowElements"] as Record<string, unknown>[])
                .find((e) => e["id"] === "Task_ReviewRequest")!;
            return ut["$attrs"];
          },
          expectedAttr: { "xsi:type": "bpmn:tTask" },
        },
        {
          label: `${name}: xmlns:bpmn repeated on Process`,
          xml: baseXml.replace("<bpmn:process id=\"Process_PurchaseRequest\"",
            `<bpmn:process id="Process_PurchaseRequest" xmlns:bpmn="${BPMN_XML_NAMESPACE}"`),
          expectWarn: [],
          inspect: (norm) => (norm["rootElements"] as Record<string, unknown>[])[1]!["$attrs"],
          expectedAttr: { "xmlns:bpmn": BPMN_XML_NAMESPACE },
        },
        {
          label: `${name}: xmlns:acme on root`,
          xml: baseXml.replace("<bpmn:definitions ", "<bpmn:definitions xmlns:acme=\"urn:example:acme\" "),
          expectWarn: [],
          inspect: (norm) => norm["$attrs"],
          expectedAttr: { "xmlns:acme": "urn:example:acme" },
        },
        {
          label: `${name}: default xmlns on root`,
          xml: baseXml.replace("<bpmn:definitions ", `<bpmn:definitions xmlns="${BPMN_XML_NAMESPACE}" `),
          expectWarn: [],
          inspect: (norm) => norm["$attrs"],
          expectedAttr: { xmlns: BPMN_XML_NAMESPACE },
        },
      ];

      for (const mut of muts) {
        const parsed = parseBpmnXml(mut.xml, index, tables);
        expect(parsed.warnings, mut.label).toStrictEqual(mut.expectWarn);
        const norm = normalizeXmlTree(projectParsedBpmn(parsed.root, index));
        expect(canonicalBytes(norm) === baseCanonical, mut.label).toBe(false);
        expect(mut.inspect(norm), mut.label).toStrictEqual(mut.expectedAttr);
      }
    }
  });

  it("verifies N-7 string rules across attributes, isBody, and text child elements", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();
    const xsd = createOmgXsdValidator();

    const makeStringTree = (attrVal: string, bodyVal: string, childVal: string) => ({
      $type: "bpmn:Definitions",
      id: "Defs_N7",
      name: attrVal,
      targetNamespace: "https://example.org/n7",
      expressionLanguage: "http://www.w3.org/1999/XPath",
      typeLanguage: "http://www.w3.org/2001/XMLSchema",
      rootElements: [{
        $type: "bpmn:Process",
        id: "Proc_N7",
        isExecutable: false,
        documentation: [{
          $type: "bpmn:Documentation",
          id: "Doc_N7",
          text: bodyVal,
          textFormat: "text/plain",
        }],
        flowElements: [{
          $type: "bpmn:ScriptTask",
          id: "ST_N7",
          isForCompensation: false,
          startQuantity: 1,
          completionQuantity: 1,
          script: childVal,
        }],
      }],
    });

    for (const s of ["a\tb\nc\rd", "&<>\"x", "  leading and trailing  ", "caf\u00e9 \u65e5\u672c\u8a9e \uD83D\uDE80"]) {
      assertRoundTripPasses(makeStringTree(s, s, s), `N-7 valid ${JSON.stringify(s)}`, index, tables, xsd);
    }
    assertRoundTripPasses(makeStringTree("   ", "ok", "ok"), "N-7 whitespace attr", index, tables, xsd);
    assertRoundTripPasses(makeStringTree("\t\n\r", "ok", "ok"), "N-7 control-ws attr", index, tables, xsd);

    const n7Cases: readonly { readonly label: string; readonly tree: Record<string, unknown>;
      readonly message: string; readonly path: string; readonly finding: string }[] = [
      { label: "empty attr", tree: makeStringTree("", "ok", "ok") as unknown as Record<string, unknown>,
        message: "N-7: empty string is not allowed", path: "$.name", finding: "empty string is not allowed" },
      { label: "empty body", tree: makeStringTree("ok", "", "ok") as unknown as Record<string, unknown>,
        message: "N-7: empty string is not allowed",
        path: "$.rootElements[0].documentation[0].text", finding: "empty string is not allowed" },
      { label: "empty child", tree: makeStringTree("ok", "ok", "") as unknown as Record<string, unknown>,
        message: "N-7: empty string is not allowed",
        path: "$.rootElements[0].flowElements[0].script", finding: "empty string is not allowed" },
      { label: "space body", tree: makeStringTree("ok", "  \t\n ", "ok") as unknown as Record<string, unknown>,
        message: "N-7: blank element text",
        path: "$.rootElements[0].documentation[0].text", finding: "blank element text" },
      { label: "space child", tree: makeStringTree("ok", "ok", "  \t\n ") as unknown as Record<string, unknown>,
        message: "N-7: blank element text",
        path: "$.rootElements[0].flowElements[0].script", finding: "blank element text" },
      { label: "ws-only ctrl body", tree: makeStringTree("ok", "\t\n\r", "ok") as unknown as Record<string, unknown>,
        message: "N-7: blank element text",
        path: "$.rootElements[0].documentation[0].text", finding: "blank element text" },
      { label: "ws-only ctrl child", tree: makeStringTree("ok", "ok", "\t\n\r") as unknown as Record<string, unknown>,
        message: "N-7: blank element text",
        path: "$.rootElements[0].flowElements[0].script", finding: "blank element text" },
    ];
    for (const c of n7Cases) {
      let caught: unknown;
      try {
        lowerToSemanticXml(c.tree);
      } catch (err) {
        caught = err;
      }
      expect(caught, c.label).toBeInstanceOf(BpmnLoweringError);
      const err = caught as BpmnLoweringError;
      expect(err.code, c.label).toBe("N-7");
      expect(err.message, c.label).toBe(c.message);
      expect(err.findings, c.label).toStrictEqual([{ code: "N-7", level: "error",
        path: c.path, message: c.finding }]);
    }

    const rawLossXml = [
      "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
      `<bpmn:definitions xmlns:bpmn="${BPMN_XML_NAMESPACE}" id="Defs_Raw" name="" ` +
        "targetNamespace=\"https://example.org/n7\" expressionLanguage=\"http://www.w3.org/1999/XPath\" " +
        "typeLanguage=\"http://www.w3.org/2001/XMLSchema\">",
      "  <bpmn:process id=\"Proc_Raw\" name=\"   \" isExecutable=\"false\">",
      "    <bpmn:documentation id=\"Doc_Empty\" textFormat=\"text/plain\"></bpmn:documentation>",
      "    <bpmn:documentation id=\"Doc_Space\" textFormat=\"text/plain\">   </bpmn:documentation>",
      "    <bpmn:scriptTask id=\"ST_Empty\" isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
      "      <bpmn:script></bpmn:script>",
      "    </bpmn:scriptTask>",
      "    <bpmn:scriptTask id=\"ST_Space\" isForCompensation=\"false\" startQuantity=\"1\" completionQuantity=\"1\">",
      "      <bpmn:script>   </bpmn:script>",
      "    </bpmn:scriptTask>",
      "  </bpmn:process>",
      "</bpmn:definitions>",
    ].join("\n") + "\n";

    const parsedRaw = normalizeXmlTree(projectParsedBpmn(parseBpmnXml(rawLossXml, index, tables).root, index));
    expect(parsedRaw["name"]).toBe("");
    const rawProc = (parsedRaw["rootElements"] as Record<string, unknown>[])[0]!;
    expect(rawProc["name"]).toBe("   ");
    const docs = rawProc["documentation"] as Record<string, unknown>[];
    expect(Object.hasOwn(docs[0]!, "text")).toBe(false);
    expect(Object.hasOwn(docs[1]!, "text")).toBe(false);
    const tasks = rawProc["flowElements"] as Record<string, unknown>[];
    expect(tasks[0]!["script"]).toBe("");
    expect(tasks[1]!["script"]).toBe("");
  });
});
